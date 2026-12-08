import { ZONES } from './metrics';
import { KPI_META, type KpiId, type StoreNode } from './rollup';
import { storeById } from './stores';

/**
 * The seams between the twin and the charts. A zone evidences KPIs (`kpis`
 * in zones.json, headline first); a KPI lives somewhere in the store. These
 * lookups let a chart row open the right zone and a zone open the right
 * chart — one dataset, two doors.
 */

export function kpiForZone(zoneId: string): KpiId {
  const z = ZONES.find((x) => x.id === zoneId);
  const k = z?.kpis?.[0] as KpiId | undefined;
  return k && k in KPI_META ? k : 'osa';
}

export function zoneForKpi(kpi: KpiId): string {
  return ZONES.find((z) => z.kpis?.includes(kpi))?.id ?? ZONES[0].id;
}

export interface Rank {
  rank: number;
  of: number;
  value: number;
  /** Peer set label, e.g. "New York D01" or "Northeast". */
  peers: string;
}

/** Where a store sits among its district (or market) on a KPI, from the same nodes the map reads. */
export function rankOf(nodes: StoreNode[], storeId: string, kpi: KpiId, scope: 'district' | 'market' = 'district'): Rank | null {
  const store = storeById(storeId);
  if (!store) return null;
  const meta = KPI_META[kpi];
  const peers = nodes.filter((n) => (scope === 'district' ? n.store.district === store.district : n.store.market === store.market) && !Number.isNaN(n.kpis[kpi]));
  const me = peers.find((n) => n.store.id === storeId);
  if (!me) return null;
  const sorted = [...peers].sort((a, b) => (meta.better === 'high' ? b.kpis[kpi] - a.kpis[kpi] : a.kpis[kpi] - b.kpis[kpi]));
  return { rank: sorted.indexOf(me) + 1, of: peers.length, value: me.kpis[kpi], peers: scope === 'district' ? store.district : store.market };
}
