import React, { useEffect, useState } from 'react';
import { IS_DEMO_ROUTE, useNetworkStore } from './hooks/useNetworkStore';
import TorusVisualization from './components/TorusVisualization';
import Sidebar from './components/Sidebar';
import SearchPanel from './components/SearchPanel';
import NodeTooltip from './components/NodeTooltip';
import QueryBar from './components/QueryBar';
import TraceInspector from './components/TraceInspector';
import DomainBrowser from './components/DomainBrowser';
import InterviewPanel from './components/InterviewPanel';
import DreamPanel from './components/DreamPanel';
import OnboardingWizard from './components/OnboardingWizard';
import ImportPanel from './components/ImportPanel';

const ONBOARDED_KEY = 'contexttorus_onboarded';

const App: React.FC = () => {
  const fetchNetwork = useNetworkStore(s => s.fetchNetwork);
  const network = useNetworkStore(s => s.network);
  const mindSource = useNetworkStore(s => s.mindSource);
  const selectedNode = useNetworkStore(s => s.selectedNode);
  const [showSearch, setShowSearch] = useState(false);
  const [showInterview, setShowInterview] = useState(false);
  const [showDream, setShowDream] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(
    () => !IS_DEMO_ROUTE && !localStorage.getItem(ONBOARDED_KEY)
  );

  const finishOnboarding = (next: 'explore' | 'import' | 'interview') => {
    localStorage.setItem(ONBOARDED_KEY, '1');
    setShowOnboarding(false);
    if (next === 'import') setShowImport(true);
    if (next === 'interview') setShowInterview(true);
  };

  useEffect(() => {
    fetchNetwork();
  }, [fetchNetwork]);

  // Backend-connected minds are written by other processes (Claude Code via
  // MCP) — refresh when the window regains focus so new memories appear.
  useEffect(() => {
    const onFocus = () => {
      if (useNetworkStore.getState().mindSource === 'backend') fetchNetwork();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [fetchNetwork]);

  return (
    <div className="flex h-full w-full bg-[#050508] text-gray-100">
      <Sidebar
        onSearchClick={() => setShowSearch(true)}
        onInterviewClick={() => { setShowDream(false); setShowInterview(true); }}
        onDreamClick={() => { setShowInterview(false); setShowDream(true); }}
      />

      {/* Canvas area */}
      <div className="relative flex-1 min-w-0">
        {network ? (
          <TorusVisualization />
        ) : (
          <div className="h-full flex items-center justify-center text-gray-500 font-mono text-sm">
            waking the mind…
          </div>
        )}

        {/* Top overlay: wordmark + mode */}
        <div className="absolute top-4 left-4 z-20 pointer-events-none">
          <div className="font-display text-lg tracking-tight text-gray-100">
            The Toroidal Mind
          </div>
          <div className="text-[10px] font-mono tracking-[0.25em] text-gray-500 uppercase mt-0.5">
            {mindSource === 'backend' && 'connected · live network'}
            {mindSource === 'saved' && 'your mind · saved in this browser'}
            {mindSource === 'demo' && 'live demo · routing in-browser'}
          </div>
        </div>

        <QueryBar />
        <DomainBrowser />
        {showInterview && <InterviewPanel onClose={() => setShowInterview(false)} />}
        {showDream && <DreamPanel onClose={() => setShowDream(false)} />}
        {!showInterview && !showDream && <NodeTooltip node={selectedNode} />}
      </div>

      <TraceInspector />

      {showSearch && <SearchPanel onClose={() => setShowSearch(false)} />}
      {showImport && <ImportPanel onClose={() => setShowImport(false)} />}
      {showOnboarding && network && <OnboardingWizard onFinish={finishOnboarding} />}
    </div>
  );
};

export default App;
