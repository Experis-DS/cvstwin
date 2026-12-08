import { useMemo } from 'react';
import { useApp } from '../state/store';
import { storeById } from '../data/stores';
import { storeSnapshot, type Context } from '../data/metrics';
import { buildLayout } from '../twin/layout';
import { deriveBeacons } from '../twin/beacons';
import { conditionAlerts } from '../data/domain';

/** Everything the store view derives from (store, hour, signals, tick). */
export function useStoreData(storeId: string | null) {
  const hour = useApp((s) => s.hour);
  const tick = useApp((s) => s.tick);
  const scenarios = useApp((s) => s.scenarios);
  const store = storeId ? storeById(storeId) : undefined;
  const layout = useMemo(() => (store ? buildLayout(store) : null), [store]);
  // Snapshots re-derive on a coarse tick so the scene doesn't churn every frame.
  const coarse = Math.floor(tick / 3);
  const ctx = useMemo<Context | null>(() => (store ? { store, hour, scenarios, tick: coarse } : null), [store, hour, scenarios, coarse]);
  const snaps = useMemo(() => (ctx ? storeSnapshot(ctx) : null), [ctx]);
  const hourBucket = Math.floor(hour * 12) / 12;
  const beacons = useMemo(() => (store && layout && snaps ? deriveBeacons(store, layout, snaps, scenarios, hourBucket, coarse) : []), [store, layout, snaps, scenarios, hourBucket, coarse]);
  const alerts = useMemo(() => (store && snaps?.floor ? conditionAlerts(store, snaps.floor, hourBucket, scenarios) : []), [store, snaps, hourBucket, scenarios]);
  return { store, layout, ctx, snaps, beacons, alerts };
}
