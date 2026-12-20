import { useEffect, useState } from 'react';

/**
 * The current time, refreshed every `intervalMs` while `running`. The clock is
 * read in callbacks, never during render, so renders stay pure.
 */
export function useNow(intervalMs: number, running = true): number {
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [intervalMs, running]);
  return now;
}
