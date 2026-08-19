// Ingestion v1 — feed the mind your notes. Markdown/text files are chunked
// (headings carry topic context) and landed as bit-states on a chosen domain.
// Everything happens in this browser; nothing is uploaded anywhere.

import React, { useEffect, useRef, useState } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';

interface Props {
  onClose: () => void;
}

const ImportPanel: React.FC<Props> = ({ onClose }) => {
  const network = useNetworkStore(s => s.network);
  const importNotes = useNetworkStore(s => s.importNotes);
  const fileInput = useRef<HTMLInputElement>(null);
  const [domain, setDomain] = useState('');
  const [report, setReport] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const domains = network?.tori ?? [];
  const targetDomain = domain || domains[0]?.domain || '';

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !targetDomain) return;
    setBusy(true);
    const lines: string[] = [];
    for (const file of Array.from(files)) {
      const text = await file.text();
      const { stored, skipped } = importNotes(text, file.name, targetDomain);
      lines.push(
        skipped > 0
          ? `${file.name}: ${stored} memories stored, ${skipped} skipped (domain full)`
          : `${file.name}: ${stored} memories stored`
      );
    }
    setReport(lines);
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div
        className="w-full max-w-md bg-[#0c0c14] border border-[#252535] rounded-2xl shadow-2xl overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-5 border-b border-[#1a1a24]">
          <h2 className="font-display text-lg font-bold text-white">Import notes</h2>
          <p className="text-xs text-gray-400 mt-2 leading-relaxed">
            Markdown and text files are chunked into memories — headings become topic
            context for the paragraphs beneath them. Everything stays in this browser.
          </p>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label htmlFor="import-domain" className="block text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mb-1.5">
              Into domain
            </label>
            <select
              id="import-domain"
              value={targetDomain}
              onChange={e => setDomain(e.target.value)}
              className="w-full px-3 py-2 bg-[#12121c] border border-[#252535] rounded-lg text-sm focus:outline-none focus:border-[#ffd9a0]/50"
            >
              {domains.map(t => (
                <option key={t.domain} value={t.domain}>
                  {t.domain} ({t.stats.totalNodes - t.stats.nodesWithContent} free stations)
                </option>
              ))}
            </select>
          </div>

          <button
            onClick={() => fileInput.current?.click()}
            disabled={busy}
            className="w-full px-4 py-6 border-2 border-dashed border-[#252535] hover:border-[#ffd9a0]/40 rounded-xl text-sm text-gray-400 hover:text-gray-200 transition-colors disabled:opacity-50"
          >
            {busy ? 'Ingesting…' : 'Choose .md / .txt files'}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".md,.markdown,.txt"
            multiple
            className="hidden"
            onChange={e => handleFiles(e.target.files)}
          />

          {report.length > 0 && (
            <div className="space-y-1">
              {report.map((line, i) => (
                <div key={i} className="text-[11px] font-mono text-[#ffd9a0]">+ {line}</div>
              ))}
              <p className="text-[10px] text-gray-500 mt-1">
                Saved to your mind. Flash a query about them, or open the domain to browse.
              </p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[#1a1a24] flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-[#252530] hover:bg-[#2a2a35] rounded-lg text-sm font-medium transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

export default ImportPanel;
