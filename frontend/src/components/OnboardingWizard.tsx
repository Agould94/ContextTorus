// First-launch onboarding — the funnel a stranger walks in five taps:
// what this is → (optional) agent key → bring your knowledge → let the mind
// interview you. Every step is skippable; "just explore" is always one click.

import React, { useState } from 'react';
import { AGENT_MODELS, getAgentModel, setAgentModel, setApiKey } from '../engine/agentLoop';
import { useNetworkStore } from '../hooks/useNetworkStore';

interface Props {
  onFinish: (next: 'explore' | 'import' | 'interview') => void;
}

const OnboardingWizard: React.FC<Props> = ({ onFinish }) => {
  const setAgentEnabled = useNetworkStore(s => s.setAgentEnabled);
  const [step, setStep] = useState(0);
  const [key, setKey] = useState('');
  const [model, setModel] = useState(getAgentModel());

  const saveKey = () => {
    if (key.trim()) {
      setApiKey(key.trim());
      setAgentModel(model);
      setAgentEnabled(true);
    }
    setStep(2);
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="w-full max-w-lg bg-[#0c0c14] border border-[#252535] rounded-2xl shadow-2xl overflow-hidden">
        {/* Progress */}
        <div className="flex gap-1 p-4 pb-0">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className={`h-1 flex-1 rounded-full transition-colors ${i <= step ? 'bg-[#ffd9a0]' : 'bg-[#1a1a24]'}`} />
          ))}
        </div>

        {step === 0 && (
          <div className="p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-white">
              <span className="text-[#ffd9a0]">◉</span> Welcome to your second mind
            </h2>
            <p className="text-sm text-gray-300 leading-relaxed">
              This constellation is a mind that learns you. Every glowing point is a memory
              with an address you can visit; ask it anything and watch the answer route
              through the network in real time. It lives entirely on this machine — nothing
              leaves unless you send it.
            </p>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setStep(1)}
                className="flex-1 px-4 py-2.5 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors"
              >
                Set it up for me
              </button>
              <button
                onClick={() => onFinish('explore')}
                className="px-4 py-2.5 bg-[#252530] hover:bg-[#2a2a35] rounded-xl text-sm font-medium transition-colors"
              >
                Just explore
              </button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-white">Give the mind a voice</h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              With an Anthropic API key the mind synthesizes real answers, asks its own
              questions, and tends its memories. The key stays in this browser and is sent
              only to api.anthropic.com. Fully optional — everything else works without it.
            </p>
            <input
              type="password"
              value={key}
              onChange={e => setKey(e.target.value)}
              placeholder="sk-ant-…  (optional)"
              autoComplete="off"
              className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm font-mono focus:outline-none focus:border-[#ffd9a0]/50"
            />
            {key.trim() && (
              <select
                value={model}
                onChange={e => setModel(e.target.value)}
                className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm focus:outline-none focus:border-[#ffd9a0]/50"
              >
                {AGENT_MODELS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            )}
            <div className="flex gap-2 pt-1">
              <button
                onClick={saveKey}
                className="flex-1 px-4 py-2.5 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors"
              >
                {key.trim() ? 'Save & continue' : 'Skip for now'}
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-white">Bring your knowledge</h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              The mind grows from what you feed it. Import markdown or text notes now, or —
              if you use Claude Code — register the ContextTorus MCP server and have it scan
              your computer for you (see the sidebar's Import panel any time).
            </p>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => onFinish('import')}
                className="flex-1 px-4 py-2.5 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors"
              >
                Import notes now
              </button>
              <button
                onClick={() => setStep(3)}
                className="px-4 py-2.5 bg-[#252530] hover:bg-[#2a2a35] rounded-xl text-sm font-medium transition-colors"
              >
                Later
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-white">Let the mind learn you</h2>
            <p className="text-xs text-gray-400 leading-relaxed">
              A short interview — mostly one-tap questions, including a research-grade
              personality mini-assessment. Watch memories form in the constellation as you
              answer{'; '}with a key set, the mind asks its own follow-ups.
            </p>
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => onFinish('interview')}
                className="flex-1 px-4 py-2.5 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors"
              >
                Start the interview
              </button>
              <button
                onClick={() => onFinish('explore')}
                className="px-4 py-2.5 bg-[#252530] hover:bg-[#2a2a35] rounded-xl text-sm font-medium transition-colors"
              >
                Finish
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OnboardingWizard;
