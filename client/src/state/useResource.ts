import { useCallback, useEffect, useRef, useState } from "react";

import { useGame } from "./store";

export type Resource<T> = {
  data: T | undefined;
  /** True only for the first load; refetches keep showing the old data. */
  loading: boolean;
  error: string;
  reload: () => void;
};

/**
 * Load page-level data (market listings, journal, water readings, ...).
 *
 * Refetches when `deps` change and, unless `followSnapshot` is false, whenever
 * the game snapshot changes — so a purchase or a feeding shows up in lists
 * without any manual wiring.
 */
export function useResource<T>(
  fetcher: () => Promise<T>,
  deps: ReadonlyArray<unknown> = [],
  options: { followSnapshot?: boolean } = {},
): Resource<T> {
  const followSnapshot = options.followSnapshot ?? true;
  const revision = useGame((state) => (followSnapshot ? state.revision : 0));
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const fetcherRef = useRef(fetcher);

  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  useEffect(() => {
    let cancelled = false;
    fetcherRef
      .current()
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError("");
      })
      .catch((failure: unknown) => {
        if (cancelled) return;
        setError(failure instanceof Error ? failure.message : "Could not load this.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, nonce, ...deps]);

  const reload = useCallback(() => setNonce((value) => value + 1), []);

  return { data, loading, error, reload };
}

/** Re-render on an interval, for countdowns and "x min ago" labels. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}
