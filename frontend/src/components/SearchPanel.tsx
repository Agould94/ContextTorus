import React, { useState, useEffect } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';

interface Props {
  onClose: () => void;
}

const SearchPanel: React.FC<Props> = ({ onClose }) => {
  const { search, searchResults, isLoading, network } = useNetworkStore();
  const DOMAINS = (network?.tori ?? []).map(t => t.domain);
  const [query, setQuery] = useState('');
  const [selectedDomains, setSelectedDomains] = useState<string[]>([]);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onClose]);

  const handleSearch = async () => {
    if (query.trim()) {
      await search(query, selectedDomains);
    }
  };

  const toggleDomain = (domain: string) => {
    setSelectedDomains(prev =>
      prev.includes(domain)
        ? prev.filter(d => d !== domain)
        : [...prev, domain]
    );
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-start justify-center pt-20 z-50">
      <div className="w-full max-w-2xl bg-[#12121a] border border-[#1a1a24] rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[#1a1a24]">
          <h2 className="text-lg font-semibold">Search Context</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-white transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Search Input */}
        <div className="p-4 border-b border-[#1a1a24]">
          <div className="flex gap-2">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              placeholder="Search topics, keywords, or phrases..."
              className="flex-1 px-4 py-3 bg-[#1a1a24] border border-[#252530] rounded-lg focus:outline-none focus:border-indigo-500"
              autoFocus
            />
            <button
              onClick={handleSearch}
              disabled={isLoading}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 rounded-lg font-medium transition-colors disabled:opacity-50"
            >
              {isLoading ? '...' : 'Search'}
            </button>
          </div>

          {/* Domain Filters */}
          <div className="mt-3 flex flex-wrap gap-2">
            {DOMAINS.map(domain => (
              <button
                key={domain}
                onClick={() => toggleDomain(domain)}
                className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                  selectedDomains.includes(domain)
                    ? 'bg-indigo-600 text-white'
                    : 'bg-[#1a1a24] text-gray-400 hover:bg-[#252530]'
                }`}
              >
                {domain}
              </button>
            ))}
          </div>
        </div>

        {/* Results */}
        <div className="max-h-96 overflow-y-auto">
          {searchResults.length === 0 ? (
            <div className="p-8 text-center text-gray-500">
              {query ? 'No results found' : 'Enter a search query to find context'}
            </div>
          ) : (
            <div className="divide-y divide-[#1a1a24]">
              {searchResults.map((result, index) => (
                <div
                  key={index}
                  className="p-4 hover:bg-[#1a1a24] cursor-pointer transition-colors"
                  onClick={() => {
                    // Could navigate to the node in the 3D view
                    onClose();
                  }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs px-2 py-0.5 rounded bg-[#252530] domain-${result.importance?.toLowerCase()}`}>
                        {result.importance}
                      </span>
                      <span className="text-xs text-gray-500">
                        Score: {(result.score * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="flex gap-1">
                      {result.topics?.slice(0, 3).map((topic, i) => (
                        <span
                          key={i}
                          className="text-xs px-2 py-0.5 rounded-full bg-[#252530] text-gray-400"
                        >
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-gray-300 line-clamp-3">
                    {result.content}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-[#1a1a24] text-xs text-gray-500 flex justify-between">
          <span>Press ESC to close</span>
          <span>{searchResults.length} results</span>
        </div>
      </div>
    </div>
  );
};

export default SearchPanel;
