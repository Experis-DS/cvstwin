import { useEffect, useRef, useState } from 'react';
import type { NarrateRequest } from '../../api/_narrate';
import { narrate, type Narrative } from './client';

/**
 * Subscribe to a narrative for a cache key. Streams partials into state,
 * settles on the final result, and re-runs when the key changes.
 */
export function useNarrative(key: string | null, build: () => { req: NarrateRequest; fallback: Narrative } | null, deps: unknown[] = []) {
  const [state, setState] = useState<Narrative | null>(null);
  const last = useRef<string | null>(null);

  useEffect(() => {
    if (!key) {
      setState(null);
      return;
    }
    if (last.current === key && state && !state.streaming) return;
    last.current = key;
    const built = build();
    if (!built) return;
    let alive = true;
    // Show the fallback immediately (never block), then stream over it.
    setState({ ...built.fallback, streaming: true });
    const h = narrate(key, built.req, built.fallback, (p) => alive && setState(p));
    h.promise.then((n) => alive && setState(n));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ...deps]);

  const regenerate = () => {
    if (!key) return;
    const built = build();
    if (!built) return;
    setState((s) => ({ ...(s ?? built.fallback), streaming: true }));
    narrate(key, built.req, built.fallback, (p) => setState(p), true).promise.then((n) => setState(n));
  };

  return { narrative: state, regenerate };
}
