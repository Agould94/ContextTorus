import { useEffect, useState } from 'react';
import { QueryTrace } from '../engine/types';

/**
 * Re-renders the subscribing component ~12fps while a trace animation is
 * running, returning elapsed ms on its timeline. Settles at timelineMs.
 */
export function useTraceClock(trace: QueryTrace | null): number {
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!trace) { setNow(0); return; }
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      const el = performance.now() - trace.startedAt;
      if (t - last > 80) {
        last = t;
        setNow(Math.min(el, trace.timelineMs));
      }
      if (el < trace.timelineMs + 250) raf = requestAnimationFrame(tick);
      else setNow(trace.timelineMs);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [trace]);

  return now;
}
