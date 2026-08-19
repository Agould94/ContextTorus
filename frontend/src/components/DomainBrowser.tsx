// The memory-perusal surface: select a domain and read everything that
// region of the mind holds, station by station, while the camera flies
// to the torus in the 3D view.

import React from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';
import { formatAge } from '../engine/ingest';

const IMPORTANCE_COLORS: Record<string, string> = {
  LOW: '#6b7280',
  MEDIUM: '#f59e0b',
  HIGH: '#22c55e',
  CRITICAL: '#ef4444',
};

const DomainBrowser: React.FC = () => {
  const selectedId = useNetworkStore(s => s.selectedTorus?.torus_id);
  // Re-derive from the live network so agent mutations show up immediately
  const torus = useNetworkStore(s =>
    s.network?.tori.find(t => t.torus_id === selectedId) ?? null
  );
  const selectTorus = useNetworkStore(s => s.selectTorus);
  const selectNode = useNetworkStore(s => s.selectNode);
  const forgetStation = useNetworkStore(s => s.forgetStation);

  if (!torus) return null;

  const stations = torus.nodes.filter(n => n.hasContent);
  const links = torus.void.linkedVoids.map(v => v.replace('torus_', ''));

  return (
    <div className="absolute top-16 left-4 z-20 w-[340px] max-h-[calc(100%-11rem)] flex flex-col bg-[#0a0a12]/92 border border-[#1a1a24] rounded-2xl backdrop-blur-md shadow-2xl shadow-black/50 overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-[#1a1a24] flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: torus.color }} />
            <h2 className="font-display text-base font-bold capitalize text-white">{torus.domain}</h2>
          </div>
          <p className="text-[10px] font-mono text-gray-500 mt-1">
            {stations.length} stations · {torus.stats.totalTokens.toLocaleString()} tokens
            {links.length > 0 && <> · linked to {links.join(', ')}</>}
          </p>
        </div>
        <button
          onClick={() => selectTorus(torus.torus_id)}
          aria-label="Close domain browser"
          className="text-gray-500 hover:text-white transition-colors px-1"
        >
          ✕
        </button>
      </div>

      {/* Stations */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#1a1a24]">
        {stations.length === 0 ? (
          <div className="p-6 text-center text-sm text-gray-500">
            This domain is empty — a new region of the mind waiting for knowledge.
          </div>
        ) : (
          stations.map(node => (
            <div
              key={node.id}
              onClick={() => selectNode(node)}
              className="group w-full text-left p-3 hover:bg-[#12121c] transition-colors cursor-pointer relative"
            >
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`Forget this memory?\n\n"${(node.compressedContext ?? '').slice(0, 120)}"`)) {
                    forgetStation(torus.domain, node.ring, node.tube);
                  }
                }}
                title="Forget this memory"
                className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 text-gray-600 hover:text-red-400 transition-all text-xs px-1"
              >
                ✕
              </button>
              <div className="flex items-center gap-2 mb-1.5">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: IMPORTANCE_COLORS[node.importance] }}
                  title={node.importance}
                />
                <span className="text-[10px] font-mono text-gray-500">
                  {torus.domain} {node.ring}.{node.tube}
                </span>
                <span className="text-[9px] font-mono text-gray-600">
                  {formatAge(node.createdAt)}{node.source && node.source !== 'seed' ? ` · ${node.source}` : ''}
                </span>
                <span className="flex-1" />
                {node.topics.slice(0, 3).map(t => (
                  <span key={t} className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#1a1a24] text-gray-400 font-mono">
                    {t}
                  </span>
                ))}
              </div>
              <p className="text-xs text-gray-300 leading-relaxed">
                {(node.compressedContext ?? '').replace(/^\[[A-Z]\]\s*/, '')}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default DomainBrowser;
