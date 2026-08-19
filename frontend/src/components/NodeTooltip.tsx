import React from 'react';
import { formatAge } from '../engine/ingest';
import { useNetworkStore } from '../hooks/useNetworkStore';

interface TorusNode {
  id: string;
  x: number;
  y: number;
  z: number;
  hasContent: boolean;
  topics: string[];
  importance: string;
  tokenCount: number;
  compressedContext?: string;
  createdAt?: number;
  lastAccessedAt?: number;
  accessCount?: number;
  source?: string;
}

interface Props {
  node: TorusNode | null;
}

const IMPORTANCE_COLORS: Record<string, string> = {
  LOW: '#6b7280',
  MEDIUM: '#f59e0b',
  HIGH: '#22c55e',
  CRITICAL: '#ef4444'
};

const NodeTooltip: React.FC<Props> = ({ node }) => {
  const runFlash = useNetworkStore(s => s.runFlash);
  const selectNode = useNetworkStore(s => s.selectNode);
  if (!node || !node.hasContent) return null;

  return (
    <div className="absolute top-4 right-4 w-80 bg-[#12121a] border border-[#1a1a24] rounded-xl shadow-2xl overflow-hidden z-50">
      {/* Header */}
      <div className="p-4 border-b border-[#1a1a24]">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Context Node</h3>
          <span
            className="text-xs px-2 py-1 rounded"
            style={{ backgroundColor: IMPORTANCE_COLORS[node.importance] + '20', color: IMPORTANCE_COLORS[node.importance] }}
          >
            {node.importance}
          </span>
        </div>
        <p className="text-xs text-gray-500 mt-1 font-mono">
          {node.id.slice(0, 20)}...
        </p>
      </div>

      {/* Topics */}
      {node.topics.length > 0 && (
        <div className="px-4 py-3 border-b border-[#1a1a24]">
          <div className="text-xs text-gray-500 mb-2">Topics</div>
          <div className="flex flex-wrap gap-1">
            {node.topics.map((topic, i) => (
              <span
                key={i}
                className="text-xs px-2 py-1 rounded-full bg-[#1a1a24] text-gray-300"
              >
                {topic}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Context Preview */}
      {node.compressedContext && (
        <div className="px-4 py-3 border-b border-[#1a1a24]">
          <div className="text-xs text-gray-500 mb-2">Compressed Context</div>
          <div className="text-sm text-gray-300 bg-[#1a1a24] rounded p-3 font-mono text-xs max-h-32 overflow-y-auto">
            {node.compressedContext}
          </div>
        </div>
      )}

      {/* Stats */}
      <div className="p-4 grid grid-cols-2 gap-3">
        <div>
          <div className="text-xs text-gray-500">Tokens</div>
          <div className="text-lg font-semibold">{node.tokenCount}</div>
        </div>
        <div>
          <div className="text-xs text-gray-500">Recalled</div>
          <div className="text-lg font-semibold">{node.accessCount ?? 0}×</div>
        </div>
        <div>
          <div className="text-xs text-gray-500">Formed</div>
          <div className="text-xs font-mono mt-1">{formatAge(node.createdAt)}</div>
        </div>
        <div>
          <div className="text-xs text-gray-500">Source</div>
          <div className="text-xs font-mono mt-1 capitalize">{node.source ?? 'seed'}</div>
        </div>
      </div>

      {/* Actions */}
      <div className="p-3 border-t border-[#1a1a24] flex gap-2">
        <button
          onClick={() => {
            selectNode(null);
            runFlash(node.topics.slice(0, 3).join(' '));
          }}
          className="flex-1 px-3 py-2 bg-[#1a1a24] hover:bg-[#252530] rounded-lg text-xs font-medium transition-colors"
        >
          Find related — flash the network
        </button>
      </div>
    </div>
  );
};

export default NodeTooltip;
