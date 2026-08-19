import React, { useState } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';
import { useTraceClock } from '../hooks/useTraceClock';
import { getApiKey } from '../engine/agentLoop';
import AgentSettings from './AgentSettings';

const QueryBar: React.FC = () => {
  const runFlash = useNetworkStore(s => s.runFlash);
  const trace = useNetworkStore(s => s.activeTrace);
  const isFlashing = useNetworkStore(s => s.isFlashing);
  const agentEnabled = useNetworkStore(s => s.agentEnabled);
  const setAgentEnabled = useNetworkStore(s => s.setAgentEnabled);
  const suggestedQueries = useNetworkStore(s => s.suggestedQueries);
  const [query, setQuery] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const now = useTraceClock(trace);

  const fire = (q: string) => {
    if (!q.trim() || isFlashing) return;
    setQuery(q);
    runFlash(q);
  };

  const toggleAgent = () => {
    if (!agentEnabled && !getApiKey()) {
      setShowSettings(true);
      return;
    }
    setAgentEnabled(!agentEnabled);
  };

  // The most recent event whose time has passed — the live status line.
  const currentEvent = trace && isFlashing
    ? [...trace.events].reverse().find(e => e.tAnim <= now)
    : null;

  return (
    <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-[min(680px,92%)] z-30">
      {/* Example prompts */}
      {!trace && (
        <div className="flex flex-wrap justify-center gap-2 mb-3">
          {suggestedQueries.map(q => (
            <button
              key={q}
              onClick={() => fire(q)}
              className="px-3 py-1.5 rounded-full text-xs text-gray-300 bg-[#12121c]/80 border border-[#252535] hover:border-[#ffd9a0]/50 hover:text-[#ffd9a0] backdrop-blur transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Live status while the flash propagates */}
      {currentEvent && (
        <div className="mb-2 text-center">
          <span className="inline-block px-3 py-1 rounded-full bg-[#0c0c14]/85 border border-[#ffd9a0]/25 text-[11px] font-mono text-[#ffd9a0] backdrop-blur">
            ▸ {currentEvent.label}
          </span>
        </div>
      )}

      <div className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-[#0c0c14]/85 border border-[#252535] backdrop-blur-md shadow-2xl shadow-black/60 focus-within:border-[#ffd9a0]/40 transition-colors">
        <span className="text-[#ffd9a0] text-lg select-none" aria-hidden>◉</span>
        <input
          type="text"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && fire(query)}
          placeholder="Ask the mind…"
          aria-label="Ask the mind"
          className="flex-1 bg-transparent text-sm text-gray-100 placeholder-gray-500 focus:outline-none font-mono"
          disabled={isFlashing}
        />
        <button
          onClick={toggleAgent}
          onDoubleClick={() => setShowSettings(true)}
          title={agentEnabled ? 'Agent mode on — double-click for settings' : 'Enable agent mode (bring your own API key)'}
          className={`px-2.5 py-1.5 rounded-xl text-[10px] font-mono tracking-wider transition-colors border ${
            agentEnabled
              ? 'border-[#ffd9a0]/50 text-[#ffd9a0] bg-[#ffd9a0]/10'
              : 'border-[#252535] text-gray-500 hover:text-gray-300 hover:border-[#3a3a4a]'
          }`}
        >
          {agentEnabled ? 'L1 AGENT' : 'L0 ONLY'}
        </button>
        <button
          onClick={() => fire(query)}
          disabled={isFlashing || !query.trim()}
          className="px-4 py-1.5 rounded-xl text-sm font-semibold bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {isFlashing ? 'Flashing…' : 'Flash'}
        </button>
      </div>

      {showSettings && <AgentSettings onClose={() => setShowSettings(false)} />}
    </div>
  );
};

export default QueryBar;
