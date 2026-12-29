import { useEffect, useState } from 'react';
import { getBeijingNowParts } from '../services/constants';

/**
 * Reactive Beijing (Asia/Shanghai, UTC+8) clock hook that refreshes on a heartbeat
 * (default every 30s) so current-hour highlights ("现") and live markers never go stale.
 */
export function useBeijingNow(intervalMs = 30_000) {
  const [nowParts, setNowParts] = useState(() => getBeijingNowParts());

  useEffect(() => {
    const sync = () => setNowParts(getBeijingNowParts());
    sync();
    const timer = window.setInterval(sync, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);

  return nowParts;
}
