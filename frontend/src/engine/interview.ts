// The interview engine — the mind learns you by asking.
//
// Three mechanisms:
// 1. Preset question packs ("quizzes for your life") — curated Q&A flows that
//    work with zero API key. Each answer lands as a bit-state through a dense
//    template, so even one-word answers become self-contained memories.
// 2. Gap analysis — an LLM audits the whole network and asks: "what's missing
//    about this person that we truly need to know and cannot get from what's
//    here?" The gaps come back as personalized questions.
// 3. Synthesis — after an interview session, the LLM composes a singular
//    synthesis of the user, stored as CRITICAL identity memories the whole
//    system can route from.

import { Network, StationNode } from './types';
import { describeNetworkForAgent } from './mindTools';
import { getApiKey, getAgentModel } from './agentLoop';

export interface InterviewQuestion {
  id: string;
  pack: string;
  prompt: string;               // what the mind asks
  domain: string;               // where the answer lands
  topics: string[];
  importance: StationNode['importance'];
  template: string;             // dense bit-state with {answer} placeholder
  context?: string;             // why the mind is asking (gap questions)
  options?: string[];           // multiple choice — tap to answer, no typing
  assessment?: {
    kind: 'bigfive' | 'typesketch';
    trait?: 'E' | 'A' | 'C' | 'N' | 'O';   // bigfive: which trait this item measures
    reversed?: boolean;                     // bigfive: reverse-scored item
    poles?: [string, string];               // typesketch: letter for option 0 / option 1
  };
}

// ---------------------------------------------------------------------------
// Preset packs — quizzes for your life
// ---------------------------------------------------------------------------

const q = (
  pack: string, prompt: string, domain: string, topics: string[],
  template: string, importance: StationNode['importance'] = 'HIGH',
): Omit<InterviewQuestion, 'id'> => ({ pack, prompt, domain, topics, template, importance });

export const LIKERT = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

// Big Five item (mini-IPIP wording, public domain)
const bf = (prompt: string, trait: 'E' | 'A' | 'C' | 'N' | 'O', reversed: boolean): Omit<InterviewQuestion, 'id'> => ({
  pack: 'bigfive', prompt, domain: 'personal', topics: ['personality', 'big-five'],
  template: '{answer}', importance: 'HIGH', options: LIKERT,
  assessment: { kind: 'bigfive', trait, reversed },
});

// Type-sketch item (own wording; yields an informal four-letter first pass)
const ts = (prompt: string, options: [string, string], poles: [string, string]): Omit<InterviewQuestion, 'id'> => ({
  pack: 'typesketch', prompt, domain: 'personal', topics: ['personality', 'type-sketch'],
  template: '{answer}', importance: 'HIGH', options,
  assessment: { kind: 'typesketch', poles: poles as [string, string] },
});

export const PRESET_PACKS: Record<string, { label: string; blurb: string; questions: Omit<InterviewQuestion, 'id'>[] }> = {
  identity: {
    label: 'Who you are',
    blurb: 'The basics the mind should never have to guess.',
    questions: [
      q('identity', 'What should I call you?', 'personal', ['name', 'identity'], 'Goes by {answer}', 'CRITICAL'),
      q('identity', 'Where do you live, and does it feel like home?', 'personal', ['location', 'home'], 'Lives in {answer}'),
      q('identity', 'What do you do — and how would you describe it to a stranger at a party?', 'work', ['role', 'career'], 'Work: {answer}', 'CRITICAL'),
      q('identity', 'What life stage are you in right now — what defines this chapter?', 'personal', ['life-stage', 'identity'], 'Current chapter: {answer}'),
      q('identity', 'Where did you grow up, and what did it leave in you?', 'personal', ['origin', 'history'], 'Grew up: {answer}', 'MEDIUM'),
    ],
  },
  people: {
    label: 'Your people',
    blurb: 'The mind should know who matters.',
    questions: [
      q('people', 'Who are the most important people in your life?', 'personal', ['relationships', 'people'], 'Most important people: {answer}', 'CRITICAL'),
      q('people', 'Who do you talk to when something goes wrong?', 'personal', ['relationships', 'support'], 'Turns to when things go wrong: {answer}'),
      q('people', 'Is there a relationship you are actively trying to invest in right now?', 'personal', ['relationships', 'goals'], 'Investing in relationship: {answer}', 'MEDIUM'),
    ],
  },
  mind: {
    label: 'How your mind works',
    blurb: 'Quick taps — planner or improviser, head or gut.',
    questions: [
      { ...q('mind', 'Where do you recharge?', 'personal', ['personality', 'energy'], 'Recharges: {answer}'),
        options: ['Around people', 'Alone', 'A mix — depends on the week'] },
      { ...q('mind', 'Planner or improviser?', 'personal', ['personality', 'planning'], 'Planning style: {answer}'),
        options: ['Planner — settled feels good', 'Improviser — options open', 'Somewhere between'] },
      { ...q('mind', 'Big decision. What do you trust first?', 'personal', ['personality', 'decisions'], 'Decides by: {answer}'),
        options: ['Analysis first', 'Gut first', 'Gut, checked by analysis'] },
      { ...q('mind', 'Your head lives in…', 'personal', ['personality', 'thinking'], 'Thinks in: {answer}'),
        options: ['Details and specifics', 'Patterns and big pictures'] },
      { ...q('mind', 'When is your brain actually good?', 'personal', ['rhythm', 'habits'], 'Peak hours: {answer}', 'MEDIUM'),
        options: ['Early morning', 'Midday', 'Evening', 'Late night'] },
    ],
  },
  bigfive: {
    label: 'Big Five (mini)',
    blurb: 'Ten research-grade items (public-domain IPIP pool). One tap each.',
    questions: [
      bf('I am the life of the party.', 'E', false),
      bf("I don't talk a lot.", 'E', true),
      bf("I sympathize with others' feelings.", 'A', false),
      bf('I am not really interested in others.', 'A', true),
      bf('I get chores done right away.', 'C', false),
      bf('I often forget to put things back in their proper place.', 'C', true),
      bf('I have frequent mood swings.', 'N', false),
      bf('I am relaxed most of the time.', 'N', true),
      bf('I have a vivid imagination.', 'O', false),
      bf('I am not interested in abstract ideas.', 'O', true),
    ],
  },
  typesketch: {
    label: 'Type sketch',
    blurb: 'Eight either/or taps → an informal four-letter first pass.',
    questions: [
      ts('A packed social weekend leaves you…', ['Energized — more, please', 'Drained — I need a quiet day'], ['E', 'I']),
      ts('You think…', ['Out loud, with people', 'Internally, then share'], ['E', 'I']),
      ts('You trust…', ["What's concrete and proven", 'Patterns and possibilities'], ['S', 'N']),
      ts('Instructions or improvisation?', ['Step-by-step details', "The gist — I'll fill in the rest"], ['S', 'N']),
      ts('Hard call at work — you lead with…', ['The logic of the thing', 'How it lands on the people'], ['T', 'F']),
      ts('The better compliment:', ['"Your reasoning is airtight"', '"You really understood them"'], ['T', 'F']),
      ts('Your ideal week is…', ['Planned, with things settled early', 'Open, with room to improvise'], ['J', 'P']),
      ts('Deadlines:', ['Finish early — hate the crunch', 'The crunch is when I come alive'], ['J', 'P']),
    ],
  },
  work: {
    label: 'Work & craft',
    blurb: 'What you build and how you like to build it.',
    questions: [
      q('work', 'What are you building or working toward right now?', 'work', ['projects', 'current'], 'Currently building: {answer}', 'CRITICAL'),
      q('work', 'What kind of work puts you in flow — and what kind drains you?', 'work', ['flow', 'preferences'], 'Flow vs drain: {answer}'),
      q('work', 'What skill are you deliberately trying to level up?', 'learning', ['skills', 'growth'], 'Leveling up: {answer}'),
      q('work', 'How do you prefer to receive information — dense and technical, or walked-through step by step?', 'personal', ['preferences', 'communication'], 'Prefers information: {answer}'),
    ],
  },
  compass: {
    label: 'Goals & fears',
    blurb: 'Where you are pointed and what stands in the way.',
    questions: [
      q('compass', 'What is the one thing you most want to accomplish this year?', 'planning', ['goals', 'year'], 'This year\'s goal: {answer}', 'CRITICAL'),
      q('compass', 'Where do you want to be in five years, honestly?', 'planning', ['goals', 'five-year'], 'Five-year direction: {answer}'),
      q('compass', 'What most often gets in your way — the honest pattern?', 'personal', ['blockers', 'self-knowledge'], 'Recurring blocker: {answer}'),
      q('compass', 'What are you avoiding right now that you know matters?', 'planning', ['avoidance', 'priorities'], 'Currently avoiding: {answer}', 'MEDIUM'),
    ],
  },
};

let counter = 0;
const withId = (base: Omit<InterviewQuestion, 'id'>): InterviewQuestion =>
  ({ ...base, id: `iq_${++counter}_${base.pack}` });

export function buildQueue(packs: string[]): InterviewQuestion[] {
  return packs.flatMap(p => (PRESET_PACKS[p]?.questions ?? []).map(withId));
}

export function answerToBitState(question: InterviewQuestion, answer: string): {
  domain: string; content: string; topics: string[]; importance: StationNode['importance'];
} {
  return {
    domain: question.domain,
    content: question.template.replace('{answer}', answer.trim()),
    topics: question.topics,
    importance: question.importance,
  };
}

// ---------------------------------------------------------------------------
// Assessment scoring — Big Five levels + the type sketch
// ---------------------------------------------------------------------------

export interface AssessmentAnswer {
  question: InterviewQuestion;
  choiceIndex: number;
}

const TRAIT_NAMES: Record<string, string> = {
  E: 'extraversion', A: 'agreeableness', C: 'conscientiousness',
  N: 'emotional reactivity', O: 'openness',
};
const LETTER_PHRASES: Record<string, string> = {
  E: 'outward-energized', I: 'inward-energized',
  S: 'concrete-minded', N: 'pattern-minded',
  T: 'logic-led', F: 'people-led',
  J: 'structure-seeking', P: 'options-keeping',
};

export function scoreAssessments(answers: AssessmentAnswer[]): { content: string; topics: string[] }[] {
  const statements: { content: string; topics: string[] }[] = [];

  // Big Five: two items per trait, 1-5 each (reversed items flipped) → 2-10
  const traitScores: Record<string, number[]> = {};
  for (const a of answers) {
    const meta = a.question.assessment;
    if (meta?.kind !== 'bigfive' || !meta.trait) continue;
    const raw = a.choiceIndex + 1;
    const value = meta.reversed ? 6 - raw : raw;
    (traitScores[meta.trait] ??= []).push(value);
  }
  const traitParts: string[] = [];
  for (const trait of ['O', 'C', 'E', 'A', 'N']) {
    const scores = traitScores[trait];
    if (!scores || scores.length < 2) continue;
    const sum = scores[0] + scores[1];
    const level = sum >= 8 ? 'high' : sum >= 5 ? 'moderate' : 'low';
    traitParts.push(`${TRAIT_NAMES[trait]} ${level}`);
  }
  if (traitParts.length > 0) {
    statements.push({
      content: `Big Five self-report (mini-IPIP): ${traitParts.join(', ')}`,
      topics: ['personality', 'big-five', 'synthesis'],
    });
  }

  // Type sketch: majority letter per axis
  const tallies: Record<string, number> = {};
  for (const a of answers) {
    const meta = a.question.assessment;
    if (meta?.kind !== 'typesketch' || !meta.poles) continue;
    const letter = meta.poles[a.choiceIndex === 0 ? 0 : 1];
    tallies[letter] = (tallies[letter] ?? 0) + 1;
  }
  const axes: Array<[string, string]> = [['E', 'I'], ['S', 'N'], ['T', 'F'], ['J', 'P']];
  const letters: string[] = [];
  const phrases: string[] = [];
  for (const [a, b] of axes) {
    const countA = tallies[a] ?? 0;
    const countB = tallies[b] ?? 0;
    if (countA + countB === 0) continue;
    const letter = countA >= countB ? a : b;
    letters.push(letter);
    phrases.push(LETTER_PHRASES[letter]);
  }
  if (letters.length === 4) {
    statements.push({
      content: `Type sketch (informal first pass, self-reported): leans ${letters.join('')} — ${phrases.join(', ')}`,
      topics: ['personality', 'type-sketch', 'synthesis'],
    });
  }

  return statements;
}

// ---------------------------------------------------------------------------
// Gap analysis — "what's missing about this person?"
// ---------------------------------------------------------------------------

function sampleMind(network: Network, maxStations = 60): string {
  const lines: string[] = [describeNetworkForAgent(network)];
  for (const torus of network.tori) {
    const stations = torus.nodes.filter(n => n.hasContent).slice(0, Math.ceil(maxStations / network.tori.length));
    for (const n of stations) {
      lines.push(`[${torus.domain}] ${(n.compressedContext ?? '').replace(/^\[[A-Z]\]\s*/, '')}`);
    }
  }
  return lines.join('\n');
}

const GAP_TOOL = {
  name: 'propose_questions',
  description: 'Propose the interview questions that would fill the most important gaps in this mind.',
  input_schema: {
    type: 'object' as const,
    properties: {
      questions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            prompt: { type: 'string', description: 'The question to ask the user, warm and direct' },
            domain: { type: 'string', description: 'Existing domain the answer belongs in' },
            topics: { type: 'array', items: { type: 'string' } },
            template: { type: 'string', description: 'Dense bit-state with {answer} placeholder, e.g. "Health context: {answer}"' },
            context: { type: 'string', description: 'One short line: why the mind is asking this' },
          },
          required: ['prompt', 'domain', 'topics', 'template'],
        },
      },
    },
    required: ['questions'],
  },
};

export async function generateGapQuestions(network: Network): Promise<InterviewQuestion[]> {
  const apiKey = getApiKey();
  if (!apiKey) return [];
  const sdk = await import('@anthropic-ai/sdk');
  const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true });

  const response = await client.messages.create({
    model: getAgentModel(),
    max_tokens: 16000,
    system:
      'You audit a personal knowledge network (a "mind") and identify what is MISSING about its owner. ' +
      'Ask yourself: what do we truly need to know about this person that cannot be derived from what is already here? ' +
      'Think about whole life areas with no coverage (health, money, relationships, history, fears), and about shallow spots where knowledge exists but the "why" is absent. ' +
      'Then call propose_questions with 5-8 questions that would fill the highest-value gaps. Never ask about things the mind already knows.',
    tools: [GAP_TOOL],
    tool_choice: { type: 'tool', name: 'propose_questions' },
    messages: [{ role: 'user', content: `Here is everything the mind currently knows:\n\n${sampleMind(network)}` }],
  });

  const toolUse = response.content.find(b => b.type === 'tool_use') as { input?: any } | undefined;
  const domains = new Set(network.tori.map(t => t.domain));
  const raw: any[] = toolUse?.input?.questions ?? [];
  return raw
    .filter(item => item?.prompt && item?.template)
    .map(item => withId({
      pack: 'gap',
      prompt: String(item.prompt),
      domain: domains.has(String(item.domain)) ? String(item.domain) : 'personal',
      topics: Array.isArray(item.topics) ? item.topics.map(String).slice(0, 4) : ['gap'],
      template: String(item.template).includes('{answer}') ? String(item.template) : `${item.template}: {answer}`,
      importance: 'HIGH',
      context: item.context ? String(item.context) : undefined,
    }));
}

// ---------------------------------------------------------------------------
// Dynamic follow-ups — the LLM interviewer digs where an answer opens a door
// ---------------------------------------------------------------------------

const FOLLOWUP_TOOL = {
  name: 'propose_followup',
  description: 'Propose at most one follow-up question, or none if the answer is complete on its own.',
  input_schema: {
    type: 'object' as const,
    properties: {
      questions: {
        type: 'array',
        maxItems: 1,
        items: {
          type: 'object',
          properties: {
            prompt: { type: 'string', description: 'The follow-up, warm and specific to what they just said' },
            domain: { type: 'string', description: 'Existing domain the answer belongs in' },
            topics: { type: 'array', items: { type: 'string' } },
            template: { type: 'string', description: 'Dense bit-state with {answer} placeholder' },
            context: { type: 'string', description: 'One short line: why you are digging here' },
          },
          required: ['prompt', 'domain', 'topics', 'template'],
        },
      },
    },
    required: ['questions'],
  },
};

export async function generateFollowUp(
  network: Network,
  lastPrompt: string,
  lastAnswer: string,
  recentExchanges: Array<{ prompt: string; answer: string }>,
): Promise<InterviewQuestion | null> {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  const sdk = await import('@anthropic-ai/sdk');
  const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true });

  const history = recentExchanges.slice(-4)
    .map(e => `Q: ${e.prompt}\nA: ${e.answer}`).join('\n\n');

  const response = await client.messages.create({
    model: getAgentModel(),
    max_tokens: 4000,
    system:
      'You are a warm, perceptive interviewer helping a personal AI learn its owner. Given their latest answer, decide whether ONE follow-up would unlock meaningfully deeper knowledge — a why behind a what, a specific behind a generality, a person or project mentioned in passing. ' +
      'Most answers need NO follow-up; propose one only when the door is genuinely open. Never re-ask what was answered, never pry into something they deflected. Keep it short and conversational. ' +
      `Existing domains: ${network.tori.map(t => t.domain).join(', ')}.`,
    tools: [FOLLOWUP_TOOL],
    tool_choice: { type: 'tool', name: 'propose_followup' },
    messages: [{
      role: 'user',
      content: `Recent exchanges:\n${history}\n\nLatest:\nQ: ${lastPrompt}\nA: ${lastAnswer}`,
    }],
  });

  const toolUse = response.content.find(b => b.type === 'tool_use') as { input?: any } | undefined;
  const item = toolUse?.input?.questions?.[0];
  if (!item?.prompt || !item?.template) return null;
  const domains = new Set(network.tori.map(t => t.domain));
  return withId({
    pack: 'followup',
    prompt: String(item.prompt),
    domain: domains.has(String(item.domain)) ? String(item.domain) : 'personal',
    topics: Array.isArray(item.topics) ? item.topics.map(String).slice(0, 4) : ['followup'],
    template: String(item.template).includes('{answer}') ? String(item.template) : `${item.template}: {answer}`,
    importance: 'HIGH',
    context: item.context ? String(item.context) : undefined,
  });
}

// ---------------------------------------------------------------------------
// Synthesis — the singular picture of the user
// ---------------------------------------------------------------------------

const SYNTHESIS_TOOL = {
  name: 'submit_synthesis',
  description: 'Submit the synthesis statements that capture who this person is.',
  input_schema: {
    type: 'object' as const,
    properties: {
      statements: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            content: { type: 'string', description: 'One dense, self-contained statement about the person' },
            topics: { type: 'array', items: { type: 'string' } },
          },
          required: ['content', 'topics'],
        },
      },
    },
    required: ['statements'],
  },
};

export interface SynthesisStatement {
  content: string;
  topics: string[];
}

export async function synthesizeUser(
  network: Network,
  sessionAnswers: Array<{ prompt: string; answer: string }>,
): Promise<SynthesisStatement[]> {
  const apiKey = getApiKey();
  if (!apiKey || sessionAnswers.length === 0) return [];
  const sdk = await import('@anthropic-ai/sdk');
  const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true });

  const answersText = sessionAnswers.map(a => `Q: ${a.prompt}\nA: ${a.answer}`).join('\n\n');

  const response = await client.messages.create({
    model: getAgentModel(),
    max_tokens: 16000,
    system:
      'You distill interview answers into a singular synthesis of a person — the compressed identity a personal AI should route every interaction through. ' +
      'Call submit_synthesis with 3-5 dense statements. Each must be self-contained, specific to this person (never generic), and capture patterns across answers rather than restating single answers.',
    tools: [SYNTHESIS_TOOL],
    tool_choice: { type: 'tool', name: 'submit_synthesis' },
    messages: [{
      role: 'user',
      content: `What the mind already knew:\n${sampleMind(network, 30)}\n\nToday's interview:\n${answersText}`,
    }],
  });

  const toolUse = response.content.find(b => b.type === 'tool_use') as { input?: any } | undefined;
  const raw: any[] = toolUse?.input?.statements ?? [];
  return raw
    .filter(s => s?.content)
    .map(s => ({
      content: String(s.content),
      topics: Array.isArray(s.topics) ? ['synthesis', ...s.topics.map(String)].slice(0, 4) : ['synthesis', 'identity'],
    }));
}
