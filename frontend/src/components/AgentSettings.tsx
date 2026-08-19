import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNetworkStore } from '../hooks/useNetworkStore';
import { AGENT_MODELS, getAgentModel, getApiKey, setAgentModel, setApiKey } from '../engine/agentLoop';

interface Props {
  onClose: () => void;
}

const AgentSettings: React.FC<Props> = ({ onClose }) => {
  const setAgentEnabled = useNetworkStore(s => s.setAgentEnabled);
  const [key, setKey] = useState(getApiKey());
  const [model, setModel] = useState(getAgentModel());

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const save = () => {
    setApiKey(key.trim());
    setAgentModel(model);
    setAgentEnabled(!!key.trim());
    onClose();
  };

  const clear = () => {
    setKey('');
    setApiKey('');
    setAgentEnabled(false);
  };

  // Portal to <body>: the query bar that opens this modal sits inside a
  // CSS-transformed wrapper, which would otherwise hijack position:fixed.
  return createPortal(
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 overflow-y-auto py-6" onClick={onClose}>
      <div
        className="w-full max-w-md bg-[#0c0c14] border border-[#252535] rounded-2xl shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-5 border-b border-[#1a1a24]">
          <h2 className="font-display text-lg font-bold text-white">Agent mode</h2>
          <p className="text-xs text-gray-400 mt-2 leading-relaxed">
            With an Anthropic API key, queries go beyond L0 lookups: a live Claude agent
            synthesizes real answers and can <span className="text-[#ffd9a0]">build its own mind</span> —
            storing new bit-states, creating domains, and wiring void links while you watch.
          </p>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label htmlFor="agent-api-key" className="block text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mb-1.5">
              Anthropic API key
            </label>
            <input
              id="agent-api-key"
              type="password"
              value={key}
              onChange={e => setKey(e.target.value)}
              placeholder="sk-ant-…"
              autoComplete="off"
              className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm font-mono focus:outline-none focus:border-[#ffd9a0]/50"
            />
            <p className="text-[10px] text-gray-500 mt-1.5 leading-relaxed">
              Stored only in this browser's localStorage and sent only to api.anthropic.com.
              This site has no server — your key never touches anything else. Usage bills to your key.
            </p>
          </div>

          <div>
            <label htmlFor="agent-model" className="block text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mb-1.5">
              Model
            </label>
            <select
              id="agent-model"
              value={model}
              onChange={e => setModel(e.target.value)}
              className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm focus:outline-none focus:border-[#ffd9a0]/50"
            >
              {AGENT_MODELS.map(m => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="p-4 border-t border-[#1a1a24] flex gap-2">
          <button
            onClick={save}
            className="flex-1 px-4 py-2 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-lg text-sm font-semibold transition-colors"
          >
            Save
          </button>
          {getApiKey() && (
            <button
              onClick={clear}
              className="px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-lg text-sm font-medium transition-colors"
            >
              Remove key
            </button>
          )}
          <button
            onClick={onClose}
            className="px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-lg text-sm font-medium transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default AgentSettings;
