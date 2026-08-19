import React, { useEffect, useRef, useState } from 'react';
import { useNetworkStore } from '../hooks/useNetworkStore';
import FormattedText from './FormattedText';
import { useTraceClock } from '../hooks/useTraceClock';
import { DOMAIN_COLORS } from '../demo/demoNetwork';
import { TraceEvent } from '../engine/types';

const EVENT_DOT: Record<TraceEvent['type'], string> = {
  caller_dispatch: '#ffd9a0',
  void_pulse: '#e8e8f0',
  void_hop: '#8a8ab0',
  station_activate: '#ffd9a0',
  synthesis: '#ffd9a0',
};

const TraceInspector: React.FC = () => {
  const trace = useNetworkStore(s => s.activeTrace);
  const clearTrace = useNetworkStore(s => s.clearTrace);
  const agentResult = useNetworkStore(s => s.agentResult);
  const isAgentRunning = useNetworkStore(s => s.isAgentRunning);
  const now = useTraceClock(trace);
  const listRef = useRef<HTMLDivElement>(null);
  const [l0Open, setL0Open] = useState(false);
  const agentActive = isAgentRunning || !!agentResult;

  const visibleEvents = trace ? trace.events.filter(e => e.tAnim <= now) : [];
  const done = trace ? now >= trace.timelineMs : false;
  const synthesisReached = trace
    ? visibleEvents.some(e => e.type === 'synthesis')
    : false;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [visibleEvents.length]);

  if (!trace) return null;

  return (
    <div className="w-[380px] shrink-0 h-full bg-[#0a0a12] border-l border-[#1a1a24] flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-[#1a1a24] flex items-center justify-between">
        <div>
          <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase">Query trace</div>
          <div className="text-sm text-gray-200 mt-1 line-clamp-2">"{trace.query}"</div>
        </div>
        <button
          onClick={clearTrace}
          aria-label="Close trace"
          className="text-gray-500 hover:text-white transition-colors px-2 py-1"
        >
          ✕
        </button>
      </div>

      {/* Tier badge */}
      <div className="px-4 py-2 border-b border-[#1a1a24] flex items-center gap-2">
        {isAgentRunning || agentResult ? (
          <>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#ffd9a0]/10 text-[#ffd9a0] border border-[#ffd9a0]/25">
              L0 + L1 · AGENT
            </span>
            <span className="text-[10px] font-mono text-gray-500">
              {isAgentRunning ? 'agent thinking…' : `${agentResult?.model} · ${agentResult ? agentResult.inputTokens + agentResult.outputTokens : 0} tokens`}
            </span>
          </>
        ) : (
          <>
            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#ffd9a0]/10 text-[#ffd9a0] border border-[#ffd9a0]/25">
              L0 · BIT-STATE TIER
            </span>
            <span className="text-[10px] font-mono text-gray-500">0 LLM calls · routing ran in your browser</span>
          </>
        )}
      </div>

      {/* Agent answer + mind-building actions */}
      {(isAgentRunning || agentResult) && (
        <div className="p-4 border-b border-[#1a1a24]">
          <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mb-2">Agent</div>
          {isAgentRunning ? (
            <p className="text-sm text-gray-500 font-mono animate-pulse">reading bit-states, deciding what to grow…</p>
          ) : agentResult?.refused ? (
            <p className="text-sm text-gray-400">The agent declined this request.</p>
          ) : agentResult?.error ? (
            <p className="text-sm text-red-400/90">{agentResult.error}</p>
          ) : (
            <FormattedText text={agentResult?.answer ?? ''} />
          )}
          {agentResult && agentResult.actions.length > 0 && (
            <div className="mt-3 space-y-1">
              <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase">Mind growth</div>
              {agentResult.actions.map((a, i) => (
                <div key={i} className="flex items-center gap-2 text-[11px] font-mono text-gray-300">
                  <span className="text-[#ffd9a0]">+</span>
                  <span>{a.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* L0 assembly — raw retrieved memories; collapses once the agent has
          composed a proper answer, since it becomes supporting evidence */}
      <div className="p-4 border-b border-[#1a1a24]">
        {agentActive ? (
          <button
            onClick={() => setL0Open(!l0Open)}
            className="w-full flex items-center justify-between text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase hover:text-gray-300 transition-colors"
          >
            <span>L0 assembly · {trace.contributions.length} memories</span>
            <span>{l0Open ? '▾ hide' : '▸ show'}</span>
          </button>
        ) : (
          <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mb-2">Synthesis</div>
        )}
        {(!agentActive || l0Open) && (
          synthesisReached ? (
            <p className={`text-sm text-gray-200 whitespace-pre-line leading-relaxed ${agentActive ? 'mt-2 text-xs text-gray-400' : ''}`}>{trace.answer}</p>
          ) : (
            <p className="text-sm text-gray-500 font-mono animate-pulse">assembling bit-states…</p>
          )
        )}
      </div>

      {/* Stats */}
      {done && (
        <div className="grid grid-cols-4 border-b border-[#1a1a24] divide-x divide-[#1a1a24]">
          {[
            { label: 'domains', value: trace.toriFlashed },
            { label: 'stations', value: trace.stationsConsulted },
            { label: 'tokens read', value: trace.tokensRead },
            { label: 'route time', value: `${trace.computeMs < 1 ? trace.computeMs.toFixed(2) : trace.computeMs.toFixed(1)}ms` },
          ].map(s => (
            <div key={s.label} className="p-3 text-center">
              <div className="text-base font-semibold text-gray-100">{s.value}</div>
              <div className="text-[9px] font-mono tracking-wider text-gray-500 uppercase mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Contributing stations */}
      {done && trace.contributions.length > 0 && (
        <div className="px-4 py-3 border-b border-[#1a1a24]">
          <div className="text-[10px] font-mono tracking-[0.2em] text-gray-500 uppercase mb-2">Knowledge trace</div>
          <div className="space-y-1.5">
            {trace.contributions.map(c => (
              <div key={c.stationId} className="flex items-center gap-2">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: DOMAIN_COLORS[c.domain] ?? '#6b7280' }}
                />
                <span className="text-[11px] font-mono text-gray-300 w-28 shrink-0">
                  {c.domain} {c.ring}.{c.tube}
                </span>
                <div className="flex-1 h-1 rounded bg-[#1a1a24] overflow-hidden">
                  <div
                    className="h-full rounded bg-[#ffd9a0]/70"
                    style={{ width: `${Math.min(c.score / 2.5, 1) * 100}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-gray-500 w-8 text-right">{c.score.toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Event log */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-1.5">
        {visibleEvents.map((e, i) => (
          <div key={i} className="flex items-start gap-2">
            <span
              className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
              style={{ backgroundColor: EVENT_DOT[e.type] }}
            />
            <span className="text-[10px] font-mono text-gray-600 w-12 shrink-0 mt-0.5">
              +{(e.tAnim / 1000).toFixed(1)}s
            </span>
            <span className="text-[11px] font-mono text-gray-400 leading-relaxed">{e.label}</span>
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-[#1a1a24] text-[10px] font-mono text-gray-600">
        Timeline is paced for the eye — the routing itself finished in {trace.computeMs < 1 ? `${(trace.computeMs * 1000).toFixed(0)}µs` : `${trace.computeMs.toFixed(1)}ms`}.
      </div>
    </div>
  );
};

export default TraceInspector;
