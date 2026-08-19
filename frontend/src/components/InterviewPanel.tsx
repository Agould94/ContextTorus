// The interview — the mind learns you by asking.
//
// Preset packs work with no API key. With agent mode on, the mind first
// audits itself for gaps ("what do I not know about this person?") and adds
// personalized questions, then closes the session by writing a synthesis.
// The panel docks beside the constellation so you watch memories land as
// you answer. Voice input via the browser's speech recognition when available.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';
import {
  AssessmentAnswer, InterviewQuestion, PRESET_PACKS, SynthesisStatement,
  buildQueue, generateFollowUp, generateGapQuestions, scoreAssessments, synthesizeUser,
} from '../engine/interview';
import { getApiKey } from '../engine/agentLoop';

interface Props {
  onClose: () => void;
}

type Phase = 'intro' | 'asking' | 'done';

const InterviewPanel: React.FC<Props> = ({ onClose }) => {
  const network = useNetworkStore(s => s.network);
  const storeInterviewAnswer = useNetworkStore(s => s.storeInterviewAnswer);
  const storeSynthesis = useNetworkStore(s => s.storeSynthesis);

  const [phase, setPhase] = useState<Phase>('intro');
  const [selectedPacks, setSelectedPacks] = useState<string[]>(Object.keys(PRESET_PACKS));
  const [useGaps, setUseGaps] = useState(!!getApiKey());
  const [queue, setQueue] = useState<InterviewQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState('');
  const [lastStored, setLastStored] = useState('');
  const [gapStatus, setGapStatus] = useState('');
  const [listening, setListening] = useState(false);
  const [synthesis, setSynthesis] = useState<SynthesisStatement[] | null>(null);
  const [assessmentResults, setAssessmentResults] = useState<SynthesisStatement[]>([]);
  const [synthesizing, setSynthesizing] = useState(false);
  const sessionAnswers = useRef<Array<{ prompt: string; answer: string }>>([]);
  const assessmentAnswers = useRef<AssessmentAnswer[]>([]);
  const followUpBudget = useRef(5);
  const indexRef = useRef(0);
  indexRef.current = index;
  const answered = sessionAnswers.current.length;

  // The LLM interviewer: after a substantive answer, maybe insert one
  // follow-up right after the current position. Runs async; the user keeps
  // moving and the follow-up slides in when ready.
  const maybeFollowUp = (question: InterviewQuestion, answerText: string) => {
    if (!getApiKey() || !network) return;
    if (followUpBudget.current <= 0) return;
    if (question.assessment || answerText.trim().split(/\s+/).length < 3) return;
    followUpBudget.current--;
    generateFollowUp(network, question.prompt, answerText, sessionAnswers.current)
      .then(fq => {
        if (!fq) { followUpBudget.current++; return; }
        setQueue(prev => {
          const at = Math.min(Math.max(indexRef.current + 1, 0), prev.length);
          return [...prev.slice(0, at), fq, ...prev.slice(at)];
        });
      })
      .catch(() => { followUpBudget.current++; });
  };

  // Voice input. The result event fires cumulatively in Chrome, so we never
  // append per event — we snapshot the typed text when the mic starts and
  // rebuild the answer as base + all final transcripts so far.
  const voiceBase = useRef('');
  const recognition = useMemo(() => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return null;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    return rec;
  }, []);

  useEffect(() => {
    if (!recognition) return;
    recognition.onresult = (e: any) => {
      let transcript = '';
      for (let i = 0; i < e.results.length; i++) {
        if (e.results[i].isFinal) transcript += e.results[i][0].transcript + ' ';
      }
      // Show interim text too, but always rebuilt from the same base
      for (let i = 0; i < e.results.length; i++) {
        if (!e.results[i].isFinal) transcript += e.results[i][0].transcript + ' ';
      }
      const base = voiceBase.current.trim();
      setAnswer(base ? `${base} ${transcript.trim()}` : transcript.trim());
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
  }, [recognition]);

  const toggleVoice = () => {
    if (!recognition) return;
    if (listening) {
      recognition.stop();
      setListening(false);
    } else {
      voiceBase.current = answer;
      setListening(true);
      recognition.start();
    }
  };

  const start = () => {
    const presets = buildQueue(selectedPacks);
    setQueue(presets);
    setIndex(0);
    setPhase('asking');
    sessionAnswers.current = [];

    if (useGaps && network && getApiKey()) {
      setGapStatus('the mind is auditing itself for gaps…');
      generateGapQuestions(network)
        .then(gaps => {
          if (gaps.length > 0) {
            setQueue(prev => [...prev, ...gaps]);
            setGapStatus(`the mind found ${gaps.length} gaps it wants to ask about — added to the end`);
          } else {
            setGapStatus('');
          }
        })
        .catch(() => setGapStatus('gap analysis failed — continuing with preset questions'));
    }
  };

  const current = queue[index];

  const advance = () => {
    if (listening && recognition) {
      recognition.stop();
      setListening(false);
    }
    voiceBase.current = '';
    setAnswer('');
    setLastStored('');
    if (index + 1 < queue.length) {
      setIndex(index + 1);
    } else {
      finish();
    }
  };

  const submit = () => {
    if (!current) return;
    if (answer.trim()) {
      const ok = storeInterviewAnswer(current, answer);
      if (ok) {
        sessionAnswers.current.push({ prompt: current.prompt, answer: answer.trim() });
        setLastStored(`stored in ${current.domain}`);
        maybeFollowUp(current, answer);
      }
    }
    advance();
  };

  // One-tap multiple choice. Assessment items are collected and scored at the
  // end; regular options store immediately like a typed answer.
  const chooseOption = (index: number) => {
    if (!current?.options) return;
    const choice = current.options[index];
    sessionAnswers.current.push({ prompt: current.prompt, answer: choice });
    if (current.assessment) {
      assessmentAnswers.current.push({ question: current, choiceIndex: index });
    } else {
      const ok = storeInterviewAnswer(current, choice);
      if (ok) {
        setLastStored(`stored in ${current.domain}`);
        maybeFollowUp(current, choice);
      }
    }
    advance();
  };

  const finish = () => {
    setPhase('done');

    // Score any completed assessments and store the profile as identity memories
    const scored = scoreAssessments(assessmentAnswers.current);
    if (scored.length > 0) {
      storeSynthesis(scored, 'user');
      setAssessmentResults(scored);
    }

    if (getApiKey() && sessionAnswers.current.length > 0 && network) {
      setSynthesizing(true);
      // Use the freshest network (answers just landed)
      const freshNetwork = useNetworkStore.getState().network!;
      synthesizeUser(freshNetwork, sessionAnswers.current)
        .then(statements => {
          if (statements.length > 0) {
            storeSynthesis(statements);
            setSynthesis(statements);
          }
        })
        .catch(() => setSynthesis(null))
        .finally(() => setSynthesizing(false));
    }
  };

  return (
    <div className="absolute top-16 right-4 z-30 w-[400px] max-h-[calc(100%-11rem)] flex flex-col bg-[#0a0a12]/95 border border-[#1a1a24] rounded-2xl backdrop-blur-md shadow-2xl shadow-black/50 overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-[#1a1a24] flex items-center justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-white">The mind learns you</h2>
          {phase === 'asking' && (
            <p className="text-[10px] font-mono text-gray-500 mt-0.5">
              question {index + 1} of {queue.length} · {answered} memories formed
            </p>
          )}
        </div>
        <button onClick={onClose} aria-label="Close interview" className="text-gray-500 hover:text-white transition-colors px-1">✕</button>
      </div>

      {/* Intro: pick packs */}
      {phase === 'intro' && (
        <div className="p-4 space-y-3 overflow-y-auto">
          <p className="text-xs text-gray-400 leading-relaxed">
            Short question flows — quizzes for your life. Every answer becomes a memory
            you'll watch land in the constellation. Skip anything; stop any time.
          </p>
          {Object.entries(PRESET_PACKS).map(([key, pack]) => (
            <label key={key} className="flex items-start gap-3 p-3 rounded-xl bg-[#12121c] border border-[#252535] cursor-pointer hover:border-[#3a3a4a] transition-colors">
              <input
                type="checkbox"
                checked={selectedPacks.includes(key)}
                onChange={() =>
                  setSelectedPacks(prev =>
                    prev.includes(key) ? prev.filter(p => p !== key) : [...prev, key])
                }
                className="mt-0.5 accent-[#ffd9a0]"
              />
              <span>
                <span className="block text-sm text-gray-100">{pack.label}</span>
                <span className="block text-[11px] text-gray-500">{pack.blurb} · {pack.questions.length} questions</span>
              </span>
            </label>
          ))}
          {getApiKey() && (
            <label className="flex items-start gap-3 p-3 rounded-xl bg-[#ffd9a0]/5 border border-[#ffd9a0]/25 cursor-pointer">
              <input
                type="checkbox"
                checked={useGaps}
                onChange={() => setUseGaps(!useGaps)}
                className="mt-0.5 accent-[#ffd9a0]"
              />
              <span>
                <span className="block text-sm text-[#ffd9a0]">Gap analysis</span>
                <span className="block text-[11px] text-gray-500">
                  The agent audits everything the mind knows and asks about what's missing.
                </span>
              </span>
            </label>
          )}
          <button
            onClick={start}
            disabled={selectedPacks.length === 0}
            className="w-full px-4 py-2.5 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors disabled:opacity-40"
          >
            Begin
          </button>
        </div>
      )}

      {/* Asking */}
      {phase === 'asking' && current && (
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="flex items-center gap-2">
            <span className={`text-[9px] font-mono tracking-wider px-2 py-0.5 rounded-full ${
              current.pack === 'gap' || current.pack === 'followup'
                ? 'bg-[#ffd9a0]/10 text-[#ffd9a0] border border-[#ffd9a0]/25'
                : 'bg-[#1a1a24] text-gray-400'
            }`}>
              {current.pack === 'gap' ? 'GAP · the mind wants to know'
                : current.pack === 'followup' ? 'FOLLOW-UP · digging deeper'
                : PRESET_PACKS[current.pack]?.label ?? current.pack}
            </span>
            <span className="text-[9px] font-mono text-gray-600">→ {current.domain}</span>
          </div>
          {current.context && (
            <p className="text-[11px] text-gray-500 italic">{current.context}</p>
          )}
          <p className="text-base text-gray-100 leading-relaxed">{current.prompt}</p>

          {/* One-tap options */}
          {current.options ? (
            <div className="space-y-2">
              {current.options.map((opt, i) => (
                <button
                  key={i}
                  onClick={() => chooseOption(i)}
                  className="w-full text-left px-4 py-2.5 rounded-xl bg-[#12121c] border border-[#252535] text-sm text-gray-200 hover:border-[#ffd9a0]/50 hover:text-[#ffd9a0] transition-colors"
                >
                  {opt}
                </button>
              ))}
              <button
                onClick={advance}
                className="w-full px-4 py-2 bg-transparent text-gray-500 hover:text-gray-300 rounded-xl text-xs transition-colors"
              >
                Skip
              </button>
            </div>
          ) : (
            <>
          <div className="relative">
            <textarea
              value={answer}
              onChange={e => setAnswer(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }}
              placeholder={listening ? 'listening…' : 'Type, or use the mic…'}
              autoFocus
              className="w-full h-24 px-3 py-2 pr-10 bg-[#12121c] border border-[#252535] rounded-xl text-sm resize-none focus:outline-none focus:border-[#ffd9a0]/50"
            />
            {recognition && (
              <button
                onClick={toggleVoice}
                title={listening ? 'Stop listening' : 'Answer by voice'}
                className={`absolute right-2 top-2 w-7 h-7 rounded-full flex items-center justify-center text-sm transition-colors ${
                  listening ? 'bg-red-500/20 text-red-400 animate-pulse' : 'bg-[#1a1a24] text-gray-400 hover:text-[#ffd9a0]'
                }`}
              >
                ●
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button
              onClick={submit}
              disabled={!answer.trim()}
              className="flex-1 px-4 py-2 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors disabled:opacity-40"
            >
              Save & next
            </button>
            <button
              onClick={advance}
              className="px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-xl text-sm font-medium transition-colors"
            >
              Skip
            </button>
          </div>
            </>
          )}
          {lastStored && (
            <p className="text-[10px] font-mono text-[#ffd9a0]">+ {lastStored}</p>
          )}
          {gapStatus && (
            <p className="text-[10px] font-mono text-gray-500">{gapStatus}</p>
          )}
        </div>
      )}

      {/* Done */}
      {phase === 'done' && (
        <div className="p-4 space-y-3 overflow-y-auto">
          <p className="text-sm text-gray-100">
            {answered > 0
              ? `${answered} new memories formed. The constellation just got brighter.`
              : 'Session ended — nothing stored this time.'}
          </p>
          {assessmentResults.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase">Personality · stored as identity</div>
              {assessmentResults.map((s, i) => (
                <p key={i} className="text-xs text-gray-200 leading-relaxed p-2.5 rounded-lg bg-[#12121c] border border-[#252535]">
                  {s.content}
                </p>
              ))}
            </div>
          )}
          {synthesizing && (
            <p className="text-xs font-mono text-gray-500 animate-pulse">composing a synthesis of you…</p>
          )}
          {synthesis && synthesis.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase">Synthesis · stored as critical identity</div>
              {synthesis.map((s, i) => (
                <p key={i} className="text-xs text-gray-200 leading-relaxed p-2.5 rounded-lg bg-[#ffd9a0]/5 border border-[#ffd9a0]/20">
                  {s.content}
                </p>
              ))}
            </div>
          )}
          <button
            onClick={onClose}
            className="w-full px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-xl text-sm font-medium transition-colors"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
};

export default InterviewPanel;
