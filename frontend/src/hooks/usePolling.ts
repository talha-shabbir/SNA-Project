// usePolling: load data, then reload it every few seconds, so the dashboard
// stays live without the user refreshing the page.
//
//   const { data, error, reload } = usePolling(() => api.monitors(), 5000);
//
// A "hook" is a reusable piece of React logic. Any page can use this one.
//
// `key`: when it changes (e.g. a different time range or monitor id), the
// data is reloaded immediately instead of at the next tick.

import { useCallback, useEffect, useRef, useState } from "react";

export function usePolling<T>(fetcher: () => Promise<T>, intervalMs = 5000, key: unknown = null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Keep the latest fetcher without restarting the timer on every render.
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const reload = useCallback(async () => {
    try {
      setData(await fetcherRef.current());
      setError(null);
    } catch (err) {
      // Keep showing the last good data, plus an error banner.
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    reload();
    const timer = setInterval(reload, intervalMs);
    // Cleanup: when the page closes, stop the timer (otherwise it would
    // keep calling the API forever in the background).
    return () => clearInterval(timer);
  }, [reload, intervalMs, key]);

  return { data, error, reload, loading: data === null && error === null };
}
