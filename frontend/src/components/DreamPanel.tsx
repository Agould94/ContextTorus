// The dream panel — watch the mind consolidate itself.
//
// Domain by domain, memories ping through the zero points while the agent
// merges duplicates, rewrites stale knowledge, reweights importance, and
// forgets junk. The log streams every decision with its reason.

import React, { useEffect, useRef } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';
import { getApiKey } from '../engine/agentLoop';

interface Props {
  onClose: () => void;
}

const DreamPanel: React.FC<Props> = ({ onClose }) => {
  const isConsolidating = useNetworkStore(s => s.isConsolidating);
  const log = useNetworkStore(s => s.consolidationLog);
  const runDream = useNetworkStore(s => s.runDream);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log.length]);

  const hasKey = !!getApiKey();
  const started = log.length > 0;

  return (
    <div className="absolute top-16 right-4 z-30 w-[400px] max-h-[calc(100%-11rem)] flex flex-col bg-[#0a0a12]/95 border border-[#1a1a24] rounded-2xl backdrop-blur-md shadow-2xl shadow-black/50 overflow-hidden">
      <div className="p-4 border-b border-[#1a1a24] flex items-center justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-white">The mind dreams</h2>
          <p className="text-[10px] font-mono text-gray-500 mt-0.5">
            consolidation · merge, rewrite, reweight, forget
          </p>
        </div>
        <button onClick={onClose} aria-label="Close dream panel" className="text-gray-500 hover:text-white transition-colors px-1">✕</button>
      </div>

      {!started && (
        <div className="p-4 space-y-3">
          <p className="text-xs text-gray-400 leading-relaxed">
            Every domain's memories are pinged through its zero point and reviewed:
            near-duplicates merge into denser knowledge, stale memories get rewritten,
            much-recalled ones are promoted, junk is forgotten. Conservative by design —
            distinct facts are never merged and identity memories are never dropped.
          </p>
          {!hasKey ? (
            <p className="text-xs text-[#ffd9a0]">Requires agent mode — set an API key first (the L0/L1 toggle).</p>
          ) : (
            <button
              onClick={() => void runDream()}
              className="w-full px-4 py-2.5 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-xl text-sm font-semibold transition-colors"
            >
              Begin the dream
            </button>
          )}
        </div>
      )}

      {started && (
        <>
          <div ref={logRef} className="flex-1 overflow-y-auto p-4 space-y-1.5">
            {log.map((line, i) => (
              <p key={i} className={`text-[11px] font-mono leading-relaxed ${
                line.startsWith('⟡') ? 'text-[#ffd9a0]' : line.startsWith('—') ? 'text-gray-200' : 'text-gray-400'
              }`}>
                {line}
              </p>
            ))}
            {isConsolidating && (
              <p className="text-[11px] font-mono text-gray-500 animate-pulse">dreaming…</p>
            )}
          </div>
          {!isConsolidating && (
            <div className="p-3 border-t border-[#1a1a24] flex gap-2">
              <button
                onClick={() => void runDream()}
                className="flex-1 px-4 py-2 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-xl text-sm font-medium transition-colors"
              >
                Dream again
              </button>
              <button
                onClick={onClose}
                className="px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-xl text-sm font-medium transition-colors"
              >
                Done
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default DreamPanel;
