import React, { useRef, useState } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';
import ImportPanel from './ImportPanel';

interface Props {
  onSearchClick: () => void;
  onInterviewClick: () => void;
  onDreamClick: () => void;
}

const Sidebar: React.FC<Props> = ({ onSearchClick, onInterviewClick, onDreamClick }) => {
  const { network, selectedTorus, selectTorus, storeContext, exportCurrentMind, importMind, resetMind } = useNetworkStore();
  const [showAddContext, setShowAddContext] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [newContext, setNewContext] = useState({ content: '', domain: '', topics: '' });
  const mindFileInput = useRef<HTMLInputElement>(null);

  const handleMindFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const ok = importMind(await file.text());
    if (!ok) window.alert('That file is not a valid ContextTorus mind export.');
  };

  const domains = network?.tori ?? [];

  const handleAddContext = async () => {
    if (newContext.content.trim()) {
      await storeContext(
        newContext.content,
        newContext.domain || domains[0]?.domain || 'technical',
        newContext.topics.split(',').map(t => t.trim()).filter(Boolean)
      );
      setNewContext({ content: '', domain: '', topics: '' });
      setShowAddContext(false);
    }
  };

  return (
    <div className="w-64 bg-[#0a0a12] border-r border-[#1a1a24] flex flex-col h-full shrink-0">
      {/* Wordmark */}
      <div className="p-4 border-b border-[#1a1a24]">
        <h1 className="font-display text-lg font-bold text-white flex items-center gap-2">
          <span className="text-[#ffd9a0]">◉</span>
          ContextTorus
        </h1>
        <p className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mt-1">
          agentic graph substrate
        </p>
      </div>

      {/* Actions */}
      <div className="p-4 space-y-2 border-b border-[#1a1a24]">
        <button
          onClick={onSearchClick}
          className="w-full px-4 py-2 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-lg text-sm font-medium transition-colors"
        >
          Search bit-states
        </button>
        <button
          onClick={() => setShowAddContext(!showAddContext)}
          className="w-full px-4 py-2 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-lg text-sm font-medium transition-colors"
        >
          Teach the mind
        </button>
        <button
          onClick={onInterviewClick}
          className="w-full px-4 py-2 bg-[#ffd9a0]/10 hover:bg-[#ffd9a0]/15 border border-[#ffd9a0]/30 text-[#ffd9a0] rounded-lg text-sm font-medium transition-colors"
        >
          Let the mind learn you
        </button>
        <button
          onClick={onDreamClick}
          className="w-full px-4 py-2 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-lg text-sm font-medium transition-colors"
        >
          Dream · consolidate
        </button>
        <button
          onClick={() => setShowImport(true)}
          className="w-full px-4 py-2 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-lg text-sm font-medium transition-colors"
        >
          Import notes
        </button>
        <div className="flex gap-2">
          <button
            onClick={exportCurrentMind}
            title="Download your whole mind as a JSON file"
            className="flex-1 px-2 py-1.5 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-lg text-xs font-medium transition-colors"
          >
            Export
          </button>
          <button
            onClick={() => mindFileInput.current?.click()}
            title="Load a previously exported mind file"
            className="flex-1 px-2 py-1.5 bg-[#12121c] hover:bg-[#1a1a28] border border-[#252535] rounded-lg text-xs font-medium transition-colors"
          >
            Load
          </button>
          <button
            onClick={() => {
              if (window.confirm('Reset to the demo mind? Your saved mind will be erased — export it first if you want to keep it.')) {
                void resetMind();
              }
            }}
            title="Erase the saved mind and restore the demo"
            className="flex-1 px-2 py-1.5 bg-[#12121c] hover:bg-[#2a1a1a] border border-[#252535] hover:border-red-900/50 rounded-lg text-xs font-medium transition-colors"
          >
            Reset
          </button>
        </div>
        <input
          ref={mindFileInput}
          type="file"
          accept=".json"
          className="hidden"
          onChange={e => handleMindFile(e.target.files)}
        />
      </div>

      {/* Add Context Form */}
      {showAddContext && (
        <div className="p-4 border-b border-[#1a1a24] space-y-3">
          <textarea
            value={newContext.content}
            onChange={(e) => setNewContext({ ...newContext, content: e.target.value })}
            placeholder="A fact the mind should hold…"
            className="w-full h-24 px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm resize-none focus:outline-none focus:border-[#ffd9a0]/50"
          />
          <select
            value={newContext.domain}
            onChange={(e) => setNewContext({ ...newContext, domain: e.target.value })}
            className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm focus:outline-none focus:border-[#ffd9a0]/50"
          >
            <option value="" disabled>Choose a domain…</option>
            {domains.map(t => (
              <option key={t.domain} value={t.domain}>{t.domain}</option>
            ))}
          </select>
          <input
            type="text"
            value={newContext.topics}
            onChange={(e) => setNewContext({ ...newContext, topics: e.target.value })}
            placeholder="Topics (comma-separated)"
            className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm focus:outline-none focus:border-[#ffd9a0]/50"
          />
          <div className="flex gap-2">
            <button
              onClick={handleAddContext}
              className="flex-1 px-4 py-2 bg-[#ffd9a0] text-[#1a1206] hover:bg-[#ffe4b8] rounded-lg text-sm font-semibold transition-colors"
            >
              Store
            </button>
            <button
              onClick={() => setShowAddContext(false)}
              className="flex-1 px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-lg text-sm font-medium transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Domains */}
      <div className="flex-1 overflow-y-auto p-4">
        <h3 className="text-[10px] font-mono font-semibold text-gray-500 uppercase tracking-[0.2em] mb-3">
          Domains
        </h3>
        <div className="space-y-1">
          {domains.map(torus => (
            <button
              key={torus.torus_id}
              onClick={() => selectTorus(torus.torus_id)}
              className={`w-full px-3 py-2 rounded-lg text-left text-sm transition-colors flex items-center justify-between ${
                selectedTorus?.torus_id === torus.torus_id
                  ? 'bg-[#1a1a28] border border-[#2a2a3a]'
                  : 'hover:bg-[#12121c]'
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full" style={{ backgroundColor: torus.color }} />
                <span className="capitalize">{torus.domain}</span>
              </div>
              <span className="text-xs font-mono text-gray-500">
                {torus.stats.nodesWithContent}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Stats */}
      {network && (
        <div className="p-4 border-t border-[#1a1a24] text-xs font-mono text-gray-500 space-y-1">
          <div className="flex justify-between">
            <span>tori</span>
            <span>{network.stats.total_tori}</span>
          </div>
          <div className="flex justify-between">
            <span>agent stations</span>
            <span>{network.stats.total_stations}</span>
          </div>
          <div className="flex justify-between">
            <span>tokens held</span>
            <span>{network.stats.total_tokens.toLocaleString()}</span>
          </div>
          <div className="flex justify-between">
            <span>void links</span>
            <span>{network.voidLinks.length}</span>
          </div>
        </div>
      )}

      {showImport && <ImportPanel onClose={() => setShowImport(false)} />}
    </div>
  );
};

export default Sidebar;
