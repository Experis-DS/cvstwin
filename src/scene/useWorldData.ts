import { useMemo } from 'react';
import { useApp } from '../state/store';
import { storeNodes, attentionQueue, type StoreNode } from '../data/rollup';
import { matchesFilters, filterCount } from '../data/stores';
import { roleById, scopeNodes } from '../data/roles';

/** Estate roll-up, re-derived on a coarse tick (~every 16 s) or when inputs change. */
export function useWorldData() {
  const hour = useApp((s) => s.hour);
  const scenarios = useApp((s) => s.scenarios);
  const tick = useApp((s) => s.tick);
  const coarse = Math.floor(tick / 4);
  const hourBucket = Math.floor(hour * 4) / 4;
  const nodes = useMemo(() => storeNodes(hourBucket, scenarios, coarse), [hourBucket, scenarios, coarse]);
  return { nodes };
}

/**
 * The slice of the estate the current seat is looking at: the role's scope
 * (a store, a district, a region, everything) narrowed by the estate
 * filters. The map, the rail, the dashboard and every lens read this.
 */
export function useScope() {
  const { nodes } = useWorldData();
  const roleId = useApp((s) => s.role);
  const filters = useApp((s) => s.filters);
  const role = roleById(roleId);
  const inScope = useMemo(() => scopeNodes(nodes, role.scope), [nodes, role]);
  const view = useMemo<StoreNode[]>(() => (filterCount(filters) ? inScope.filter((n) => matchesFilters(n.store, filters)) : inScope), [inScope, filters]);
  const queue = useMemo(() => attentionQueue(view, 8), [view]);
  return { nodes, role, scope: role.scope, inScope, view, queue, filters, filtered: filterCount(filters) > 0 };
}
