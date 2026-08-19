// Telegram bridge — the mind in your pocket.
//
// The daemon long-polls a Telegram bot: message it a question from anywhere
// and the answer routes through your mind (full agent turn when a key is
// configured — so the conversation grows the mind, not just reads it), and
// every reply carries its knowledge trace. Dream digests arrive here too.
//
// Pairing: the first chat to send the 6-digit code printed in the daemon
// console becomes the bound owner; every other chat is ignored forever.
// No dependencies — Node's global fetch against api.telegram.org.

import { Network } from '../frontend/src/engine/types';
import { flashQuery } from '../frontend/src/engine/flashQuery';
import { runAgentTurn } from '../frontend/src/engine/agentLoop';
import { describeNetworkForAgent } from '../frontend/src/engine/mindTools';

export interface TelegramDeps {
  token: string;
  boundChatId?: number;
  saveChatId: (chatId: number) => void;
  readMind: () => Network;
  applyMind: (network: Network) => void;
  agent: { apiKey?: string; model?: string };
  triggerDream: () => Promise<void>;
  log: (line: string) => void;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Telegram legacy-Markdown: our **bold** becomes *bold*. */
const toTelegramMd = (text: string) => text.replace(/\*\*(.+?)\*\*/g, '*$1*');

export function startTelegramBridge(deps: TelegramDeps): { sendToOwner: (text: string) => Promise<void> } {
  let chatId: number | null = deps.boundChatId ?? null;
  const pairCode = String(Math.floor(100000 + Math.random() * 900000));

  const api = async (method: string, params: Record<string, unknown>): Promise<any> => {
    const res = await fetch(`https://api.telegram.org/bot${deps.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    return res.json();
  };

  const send = async (to: number, text: string): Promise<void> => {
    // Telegram caps messages at 4096 chars — chunk long answers
    for (let i = 0; i < text.length; i += 3800) {
      const chunk = text.slice(i, i + 3800);
      const md = await api('sendMessage', { chat_id: to, text: chunk, parse_mode: 'Markdown' });
      if (!md?.ok) await api('sendMessage', { chat_id: to, text: chunk }); // markdown parse failed — send plain
    }
  };

  const answerQuery = async (text: string): Promise<string> => {
    const network = deps.readMind();
    const trace = flashQuery(network, text);
    const traceLine = trace.stationsConsulted > 0
      ? `\n\n_${trace.toriFlashed} domains · ${trace.stationsConsulted} memories · ${trace.contributions.slice(0, 4).map(c => `${c.domain} ${c.ring}.${c.tube}`).join(', ')}_`
      : '';

    if (deps.agent.apiKey) {
      let current = network;
      const result = await runAgentTurn(network, text, trace, (updated) => {
        current = updated;
        deps.applyMind(current);
      }, deps.agent);
      if (result.error) return `Agent error: ${result.error}${traceLine}`;
      if (result.refused) return `The agent declined this request.${traceLine}`;
      const growth = result.actions.length > 0
        ? `\n\n_mind growth: ${result.actions.map(a => a.label).join('; ')}_`
        : '';
      return toTelegramMd(result.answer) + traceLine + growth;
    }

    // L0 only — assembled bit-states
    return trace.answer + traceLine;
  };

  const handle = async (msg: any): Promise<void> => {
    const from: number = msg.chat.id;
    const text: string = (msg.text ?? '').trim();
    if (!text) return;

    if (chatId === null) {
      if (text === pairCode) {
        chatId = from;
        deps.saveChatId(from);
        deps.log(`telegram: paired with chat ${from}`);
        await send(from, 'Paired. This chat is now the voice of your mind — ask me anything. /mind for an overview, /dream to consolidate now.');
      } else {
        await send(from, 'This bot is the voice of a ContextTorus mind, and it is not paired yet. Send the 6-digit pairing code shown in the daemon console.');
      }
      return;
    }
    if (from !== chatId) return; // strangers are ignored

    if (text === '/start') {
      await send(chatId, 'Ask me anything — I answer from your mind and grow it as we talk. /mind for an overview, /dream to consolidate now.');
      return;
    }
    if (text === '/mind') {
      await send(chatId, describeNetworkForAgent(deps.readMind()));
      return;
    }
    if (text === '/dream') {
      await send(chatId, 'Dreaming — the digest will arrive here when it finishes…');
      void deps.triggerDream();
      return;
    }

    await api('sendChatAction', { chat_id: chatId, action: 'typing' });
    try {
      await send(chatId, await answerQuery(text));
    } catch (e: any) {
      await send(chatId, `Something went wrong: ${e?.message ?? e}`);
    }
  };

  // Long-poll loop
  void (async () => {
    if (chatId === null) {
      deps.log(`telegram: bot connected but not paired — message it the code ${pairCode} to bind this mind`);
    } else {
      deps.log(`telegram: bridge live (paired chat ${chatId})`);
    }
    let offset = 0;
    for (;;) {
      try {
        const res = await api('getUpdates', { timeout: 50, offset, allowed_updates: ['message'] });
        if (res?.ok && Array.isArray(res.result)) {
          for (const update of res.result) {
            offset = Math.max(offset, update.update_id + 1);
            if (update.message) await handle(update.message);
          }
        } else if (res && !res.ok) {
          deps.log(`telegram: API error ${res.error_code} ${res.description ?? ''} — retrying in 10s`);
          await sleep(10_000);
        }
      } catch (e: any) {
        deps.log(`telegram: poll failed (${e?.message ?? e}) — retrying in 10s`);
        await sleep(10_000);
      }
    }
  })();

  return {
    sendToOwner: async (text: string) => {
      if (chatId !== null) await send(chatId, toTelegramMd(text));
    },
  };
}
