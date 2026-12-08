import { useEffect } from 'react';
import { CURATED_STORES } from '../data/stores';
import { storeSnapshot, zonesFor, zoneById } from '../data/metrics';
import { useApp } from '../state/store';
import { briefingRequest, cacheKey, getCached, narrate, proxyAvailable, templateBriefing, templateNarrative, zoneRequest } from './client';

/**
 * Presenter safety net: warm the cache on load for the curated stores' default
 * state (briefing + every zone), two calls at a time, lowest priority.
 */
export function useWarmCache() {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!(await proxyAvailable())) return;
      const hour = useApp.getState().hour;
      const jobs: (() => Promise<unknown>)[] = [];
      for (const store of CURATED_STORES) {
        const ctx = { store, hour, scenarios: [] as string[] };
        const snaps = storeSnapshot(ctx);
        const bk = cacheKey('briefing', store.id, null, [], hour);
        if (!getCached(bk)) jobs.push(() => narrate(bk, briefingRequest(store, snaps, hour, []), templateBriefing(store, snaps)).promise);
        for (const z of zonesFor(store)) {
          const k = cacheKey('zone', store.id, z.id, [], hour);
          if (!getCached(k)) jobs.push(() => narrate(k, zoneRequest('zone', store, zoneById(z.id), snaps[z.id], hour, []), templateNarrative(z, snaps[z.id])).promise);
        }
      }
      // Two at a time so live user calls always win.
      let i = 0;
      const worker = async () => {
        while (!cancelled && i < jobs.length) {
          const job = jobs[i++];
          await job().catch(() => {});
          await new Promise((r) => setTimeout(r, 400));
        }
      };
      await Promise.all([worker(), worker()]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
}
