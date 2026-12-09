import type { FeatureKey, StoreConfig } from '../config/types';
import { ALL_STORES, CURATED_STORES } from './stores';
import { clamp, gaussianBump, hashString } from './rng';
import { SCENARIOS, storeSnapshot, zonesFor, type ZoneSnapshot } from './metrics';

/**
 * Estate roll-up. The curated twins run the full zone engine; the ~9,000
 * display stores use this cheap model so the national heat field, the
 * dashboard and the query engine can re-derive in a few milliseconds.
 *
 * One KPI (or a small family) per priority: locked-case interactions,
 * out-of-stocks, wait times by service point, traffic and time in store,
 * signage, category engagement, resets and store conditions.
 */

export const KPI_IDS = ['lockedResp', 'lockedConv', 'osa', 'oosFacings', 'endcapOsa', 'signage', 'catConv', 'waitFront', 'waitSco', 'waitRx', 'waitDrive', 'waitPhoto', 'traffic', 'timeInStore', 'reset', 'clean'] as const;
export type KpiId = (typeof KPI_IDS)[number];

export type KpiArea = 'Locked cases' | 'Out-of-stocks' | 'Wait times' | 'Traffic' | 'Signage' | 'Category engagement' | 'Resets' | 'Store conditions';

export interface KpiMeta {
  id: KpiId;
  label: string;
  short: string;
  unit: '%' | 'n' | 's' | 'min' | 'pts';
  better: 'high' | 'low';
  warn: number;
  alert: number;
  target: number;
  decimals: number;
  /** How this KPI aggregates across stores. */
  agg: 'mean' | 'sum';
  area: KpiArea;
  /** Only stores with this service report the KPI. */
  requires?: FeatureKey;
}

const K = (id: KpiId, label: string, short: string, unit: KpiMeta['unit'], better: KpiMeta['better'], warn: number, alert: number, target: number, decimals: number, area: KpiArea, extra: Partial<KpiMeta> = {}): KpiMeta => ({ id, label, short, unit, better, warn, alert, target, decimals, agg: 'mean', area, ...extra });

export const KPI_META: Record<KpiId, KpiMeta> = {
  lockedResp: K('lockedResp', 'Locked-case response time', 'Locked response', 's', 'low', 90, 150, 75, 0, 'Locked cases'),
  lockedConv: K('lockedConv', 'Locked-case approach to basket', 'Locked conversion', '%', 'high', 55, 42, 62, 1, 'Locked cases'),
  osa: K('osa', 'On-shelf availability', 'Availability', '%', 'high', 95, 91, 97, 1, 'Out-of-stocks'),
  oosFacings: K('oosFacings', 'Empty facings', 'Empty facings', 'n', 'low', 30, 55, 20, 0, 'Out-of-stocks', { agg: 'sum' }),
  endcapOsa: K('endcapOsa', 'End-cap availability', 'End caps', '%', 'high', 96, 90, 98, 1, 'Out-of-stocks'),
  signage: K('signage', 'Signage compliance', 'Signage', '%', 'high', 96, 92, 98, 1, 'Signage'),
  catConv: K('catConv', 'Category approach to basket', 'Shelf conversion', '%', 'high', 38, 31, 43, 1, 'Category engagement'),
  waitFront: K('waitFront', 'Staffed checkout wait', 'Staffed checkout', 'min', 'low', 4, 7, 3, 1, 'Wait times'),
  waitSco: K('waitSco', 'Self-checkout wait', 'Self-checkout', 'min', 'low', 3, 5, 2, 1, 'Wait times'),
  waitRx: K('waitRx', 'Pharmacy wait', 'Pharmacy', 'min', 'low', 8, 14, 6, 1, 'Wait times'),
  waitDrive: K('waitDrive', 'Drive-thru wait', 'Drive-thru', 'min', 'low', 6, 11, 5, 1, 'Wait times', { requires: 'driveThru' }),
  waitPhoto: K('waitPhoto', 'Photo wait', 'Photo', 'min', 'low', 5, 9, 4, 1, 'Wait times', { requires: 'photoLab' }),
  traffic: K('traffic', 'Traffic vs. forecast', 'Traffic', '%', 'high', 92, 82, 100, 1, 'Traffic'),
  timeInStore: K('timeInStore', 'Time in store', 'Time in store', 'min', 'low', 16, 22, 11, 1, 'Traffic'),
  reset: K('reset', 'Reset completion', 'Resets', '%', 'high', 92, 80, 100, 1, 'Resets'),
  clean: K('clean', 'Store condition score', 'Conditions', 'pts', 'high', 88, 78, 92, 0, 'Store conditions'),
};

/** NaN where a store has no such service (no drive-thru lane, no photo lab, no registers of its own). */
export type Kpis = Record<KpiId, number>;

/* ---- fast numeric noise (no string building in the hot loop) ---- */

const STORE_SEED = new Map<string, number>(ALL_STORES.map((s) => [s.id, hashString(s.id)]));

function mix(a: number, b: number, c: number) {
  let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b) ^ Math.imul(c + 0x7f4a7c15, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296; // [0,1)
}
/** [-1,1] noise for (store, kpi, day). */
const n3 = (seed: number, k: number, day: number) => mix(seed, k, day + 1000) * 2 - 1;

/** Which signals apply to this store. */
export function scenariosFor(store: StoreConfig, ids: string[]) {
  return SCENARIOS.filter((s) => ids.includes(s.id) && (!s.markets || s.markets.includes(store.market)) && (!s.regions || s.regions.includes(store.region)));
}

/** Regional texture so roll-ups have something to say: labor market, store age, delivery cadence. */
const REGION_BIAS: Record<StoreConfig['region'], number> = { Northeast: -0.8, Southeast: 0.5, Midwest: 0.3, 'South Central': 0.6, Mountain: -0.2, West: -0.5 };

/**
 * Local texture: each market and district pulls every KPI a little (who runs
 * it, the labor market, store age), and that pull drifts over the month on a
 * regional phase. Without it every roll-up by place reads the same. Curated
 * stores are left alone, because their numbers come from the zone engine.
 */
const REGION_PHASE: Record<StoreConfig['region'], number> = { Northeast: 0, Southeast: 6, Midwest: 12, 'South Central': 18, Mountain: 24, West: 30 };
const PLACE = new Map<string, Float32Array>();
for (const s of ALL_STORES) {
  if (s.drillable) continue;
  const a = new Float32Array(KPI_IDS.length + 1);
  const ms = hashString(s.market);
  const ds = hashString(s.district);
  a[0] = REGION_PHASE[s.region] + (ms % 7);
  for (let k = 1; k <= KPI_IDS.length; k++) a[k] = 0.6 * (mix(ms, k, 7) * 2 - 1) + 0.4 * (mix(ds, k, 11) * 2 - 1);
  PLACE.set(s.id, a);
}

export const TODAY_DOW = new Date().getDay();
/** Weekday shape, Sunday first: Monday is the pharmacy's heaviest day; the front store is busiest Friday to Sunday. */
const DOW_RX = [-0.45, 1, 0.55, 0.25, 0.15, 0.35, -0.3];
const DOW_FRONT = [0.7, -0.1, -0.25, -0.15, 0.05, 0.6, 1];
export const dowOf = (dayOffset: number) => (((TODAY_DOW + dayOffset) % 7) + 7) % 7;

/**
 * Cheap KPI model. `dayOffset` 0 = today, -1 = yesterday … Signals shape the
 * current week (dayOffset ≥ -6) so a storm reads as a window in the trend
 * charts, not a single point.
 */
export function storeKpis(store: StoreConfig, hour: number, scenarios: string[], dayOffset = 0): Kpis {
  const seed = STORE_SEED.get(store.id) ?? hashString(store.id);
  const st = store.story;
  const lockedSlow = st.lockedSlow ?? 0;
  const staff = st.understaffed ?? 0;
  const oos = st.oos ?? 0;
  const tag = st.tagGaps ?? 0;
  const busy = st.trafficHigh ?? 0;
  const rx = st.rxBacklog ?? 0;
  const messy = st.messy ?? 0;
  const lag = st.resetLag ?? 0;
  const sco = st.scoTrouble ?? 0;
  const f = store.features;
  const urban = store.area === 'Urban' ? 1 : 0;
  const rural = store.area === 'Rural' ? 1 : 0;
  const reg = REGION_BIAS[store.region];
  const t = clamp((hour - 7) / 15, 0, 1); // day progress
  const peak = gaussianBump(hour, 17.5, 2.2) + 0.5 * gaussianBump(hour, 12.5, 1.5);
  const wd = dowOf(dayOffset);
  const active = dayOffset >= -6 ? scenariosFor(store, scenarios) : [];
  const has = (id: string) => (active.some((s) => s.id === id) ? 1 : 0);
  const hurricane = has('hurricane');
  const winter = has('winterStorm');
  const heat = has('heat');
  const flu = has('fluSurge');
  const festival = has('festival');
  // Slow drift across the month so 30-day trends have a shape.
  const drift = Math.sin((dayOffset + (seed % 7)) / 4.5) * 1.2;
  const N = (k: number) => n3(seed, k, dayOffset);
  // A component every store shares on a given day (weather, the calendar, a promotion landing), so roll-ups move day to day.
  const D = (k: number) => n3(0x51ed, k, dayOffset) * 0.6 + n3(0x51ed, k, dayOffset - 1) * 0.4;
  const rxDow = DOW_RX[wd];
  const frontDow = DOW_FRONT[wd];
  const pl = PLACE.get(store.id);
  const wave = pl ? Math.sin((dayOffset + pl[0]) / 5.5) * 0.3 : 0;
  /** Roughly [-1.3, 1.3]: this store's market and district pull on KPI k, today. */
  const P = (k: number) => (pl ? pl[k] + wave : 0);
  /** Regional pull for the KPIs that did not already carry one (positive is the better side). */
  const rg = pl ? reg : 0;

  const lockedResp = clamp(56 + urban * 22 + lockedSlow * 72 + staff * 40 + busy * 12 + peak * 18 + (f.open24 ? 8 : 0) - rural * 10 + hurricane * 30 + festival * 22 + flu * 8 - reg * 4 + P(1) * 9 + frontDow * 5 + D(1) * 5 + N(1) * 10, 15, 300);
  const lockedConv = clamp(63.5 - (lockedResp - 60) * 0.16 - staff * 4 + rural * 3 + D(2) * 0.9 + N(2) * 3.5, 15, 90);
  const osa = clamp(96.5 + reg * 0.4 - oos * 5.5 - staff * 1.8 - urban * 0.5 - t * 1.2 - hurricane * 4.5 - winter * 2.5 - flu * 2 - heat * 1.2 - festival * 1 + drift * 0.4 + P(3) * 0.7 - frontDow * 0.25 + D(3) * 0.35 + N(3) * 1.1, 70, 100);
  const oosFacings = Math.max(0, Math.round((100 - osa) * store.template.aisles * 0.85 + N(4) * 2));
  const endcapOsa = clamp(97.1 - oos * 5 - staff * 1.5 - t * 1.5 - hurricane * 6 - flu * 3 - festival * 2.5 - heat * 2.5 + rg * 0.4 + P(5) * 0.8 - frontDow * 0.4 + D(5) * 0.45 + N(5) * 1.4, 60, 100);
  const signage = clamp(97.3 + reg * 0.3 - tag * 6 - lag * 3 - staff * 1 + drift * 0.3 + P(6) * 0.7 + D(6) * 0.3 + N(6) * 1.0, 70, 100);
  const catConv = clamp(42.5 - oos * 6 - tag * 2 + (store.layout === 'Drive aisle' ? 1.2 : 0) - urban * 1.5 + rural * 1.5 + flu * 2 + hurricane * 2.5 + rg * 0.8 + P(7) * 1.6 + frontDow * 0.5 + D(7) * 0.7 + N(7) * 2.2, 15, 70);
  const waitFront = f.inTarget ? NaN : clamp(2.0 + staff * 2.6 + busy * 1.6 + urban * 0.6 + peak * 1.6 + hurricane * 2.2 + festival * 1.6 + flu * 0.4 - winter * 0.5 - rg * 0.3 + P(8) * 0.45 + frontDow * 0.35 + D(8) * 0.18 + N(8) * 0.6, 0.3, 15);
  const waitSco = store.template.selfCheckouts === 0 ? NaN : clamp(1.2 + sco * 2.2 + busy * 0.9 + peak * 0.9 + hurricane * 1.2 + festival * 1.1 - rg * 0.2 + P(9) * 0.3 + frontDow * 0.2 + D(9) * 0.1 + N(9) * 0.4, 0.2, 10);
  const waitRx = clamp(5.0 + rx * 5.5 + staff * 1.6 + peak * 2.6 - (f.driveThru ? 0.6 : 0) + (f.inTarget ? 0.8 : 0) + flu * 2.6 + hurricane * 3 + winter * 0.6 - rg * 0.55 + P(10) * 0.9 + rxDow * 0.9 + D(10) * 0.35 + N(10) * 1.1, 1, 30);
  const waitDrive = f.driveThru ? clamp(4.0 + rx * 4 + peak * 2 + flu * 1.8 + winter * 1.4 + hurricane * 2 - rg * 0.4 + P(11) * 0.7 + rxDow * 0.7 + D(11) * 0.3 + N(11) * 0.9, 0.5, 25) : NaN;
  const waitPhoto = f.photoLab ? clamp(2.5 + staff * 2 + peak * 0.9 + festival * 1.2 - rg * 0.2 + P(12) * 0.4 + frontDow * 0.5 + D(12) * 0.2 + N(12) * 0.7, 0.3, 15) : NaN;
  const traffic = clamp(100 + busy * 5 + hurricane * 30 - winter * 32 + flu * 11 + festival * 24 + heat * 6 + drift + P(13) * 2.5 + D(13) * 1.6 + N(13) * 4, 40, 170);
  const timeInStore = clamp(11.2 + (f.multiLevel ? 2.4 : 0) - (f.inTarget ? 3.5 : 0) + rx * 1.6 + lockedSlow * 1.2 + staff * 0.8 + flu * 1 - rg * 0.4 + P(14) * 0.7 + frontDow * 0.45 + D(14) * 0.2 + N(14) * 0.9, 3, 30);
  const reset = clamp(95.5 - lag * 20 - staff * 5 - winter * 6 - hurricane * 8 + t * 2 + reg * 0.6 + P(15) * 2 + D(15) * 0.5 + N(15) * 2.5, 30, 100);
  const clean = clamp(92.5 - messy * 14 - staff * 5 - busy * 2.5 - (f.open24 ? 2.5 : 0) - urban * 1.5 - t * 3 - winter * 4 - festival * 5 - hurricane * 5 + rg * 1.2 + P(16) * 1.8 - frontDow * 0.6 + D(16) * 0.5 + N(16) * 2.2, 40, 100);
  return { lockedResp, lockedConv, osa, oosFacings, endcapOsa, signage, catConv, waitFront, waitSco, waitRx, waitDrive, waitPhoto, traffic, timeInStore, reset, clean };
}

/** Curated stores: read the same KPIs off the full zone engine (each metric names the KPI it feeds) so map and twin agree. */
export function kpisFromSnapshot(snaps: Record<string, ZoneSnapshot>): Kpis {
  const out = Object.fromEntries(KPI_IDS.map((k) => [k, NaN])) as Kpis;
  for (const snap of Object.values(snaps)) for (const m of snap.metrics) if (m.kpi && m.kpi in out) out[m.kpi as KpiId] = m.value;
  return out;
}

export function severity(meta: KpiMeta, v: number) {
  if (Number.isNaN(v)) return 0;
  const s = meta.better === 'low' ? (v - meta.warn) / (meta.alert - meta.warn) : (meta.warn - v) / (meta.warn - meta.alert);
  return clamp(s, 0, 1);
}

export function formatKpi(meta: KpiMeta, v: number, decimals = meta.decimals) {
  if (Number.isNaN(v)) return '—';
  const n = v.toFixed(decimals);
  return meta.unit === '%' ? `${n}%` : meta.unit === 's' ? `${n} s` : meta.unit === 'min' ? `${n} min` : Number(n).toLocaleString('en-US');
}

export type Status = 'good' | 'watch' | 'act';
export const statusOf = (meta: KpiMeta, v: number): Status => {
  const s = severity(meta, v);
  return s >= 0.5 ? 'act' : s > 0 ? 'watch' : 'good';
};
export const STATUS_LABEL: Record<Status, string> = { good: 'On target', watch: 'Watch', act: 'Act now' };

/* ---- map nodes ---- */

export interface StoreNode {
  store: StoreConfig;
  kpis: Kpis;
  /** 0 calm … 1 alert. Max severity across the KPIs a store team can act on today. */
  urgency: number;
  worst: KpiId;
  worstLabel: string;
  headline: string;
}

export const URGENCY_KPIS: KpiId[] = ['lockedResp', 'osa', 'waitFront', 'waitRx', 'waitDrive', 'signage', 'reset', 'clean'];

export function nodeFromKpis(store: StoreConfig, kpis: Kpis): StoreNode {
  let worst: KpiId = 'osa';
  let worstS = -1;
  for (const k of URGENCY_KPIS) {
    const s = severity(KPI_META[k], kpis[k]);
    if (s > worstS) {
      worstS = s;
      worst = k;
    }
  }
  const meta = KPI_META[worst];
  return { store, kpis, urgency: clamp(worstS, 0, 1), worst, worstLabel: meta.label, headline: `${meta.short} ${formatKpi(meta, kpis[worst])}` };
}

let nodeCache: { key: string; nodes: StoreNode[] } | null = null;

/** Per-store roll-up for the whole estate, memoised on (hour bucket, signals, tick). */
export function storeNodes(hour: number, scenarios: string[], tick = 0): StoreNode[] {
  const key = `${Math.round(hour * 4)}|${[...scenarios].sort().join('+')}|${tick}`;
  if (nodeCache && nodeCache.key === key) return nodeCache.nodes;
  const curated = new Set(CURATED_STORES.map((s) => s.id));
  const nodes = ALL_STORES.map((store) => {
    const kpis = curated.has(store.id) ? kpisFromSnapshot(storeSnapshot({ store, hour, scenarios, tick })) : storeKpis(store, hour, scenarios, 0);
    return nodeFromKpis(store, kpis);
  });
  nodeCache = { key, nodes };
  return nodes;
}

/* ---- aggregation ---- */

/** Mean (or sum) over the stores that report the KPI. */
export function aggregateValues(meta: KpiMeta, values: ArrayLike<number>): number {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (Number.isNaN(v)) continue;
    sum += v;
    n++;
  }
  if (!n) return NaN;
  return meta.agg === 'sum' ? sum : sum / n;
}

export function aggregate(nodes: StoreNode[], k: KpiId): number {
  return aggregateValues(
    KPI_META[k],
    nodes.map((n) => n.kpis[k]),
  );
}

export interface KpiRead {
  id: KpiId;
  meta: KpiMeta;
  raw: number;
  value: string;
  /** Signed gap to target in the KPI's own unit, as text. */
  delta: string;
  status: Status;
  /** Stores past the warn threshold. */
  flagged: number;
  reporting: number;
}

export function readKpi(nodes: StoreNode[], id: KpiId): KpiRead {
  const meta = KPI_META[id];
  const raw = aggregate(nodes, id);
  const reporting = nodes.filter((n) => !Number.isNaN(n.kpis[id])).length;
  const perStore = meta.agg === 'sum' ? raw / Math.max(1, reporting) : raw;
  const gap = perStore - meta.target;
  const unit = meta.unit === '%' ? ' pts' : meta.unit === 'pts' ? ' pts' : meta.unit === 'n' ? '' : ` ${meta.unit}`;
  const delta = Number.isNaN(raw) ? 'not offered in this selection' : `${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(meta.unit === 'n' || meta.unit === 's' ? 0 : 1)}${unit} vs. target${meta.agg === 'sum' ? ' per store' : ''}`;
  return { id, meta, raw, value: formatKpi(meta, raw, meta.agg === 'sum' ? 0 : meta.decimals), delta, status: statusOf(meta, perStore), flagged: nodes.filter((n) => severity(meta, n.kpis[id]) > 0).length, reporting };
}

export function attentionQueue(nodes: StoreNode[], limit = 8) {
  // Drillable twins float when they are in trouble; otherwise pure urgency order.
  return [...nodes].sort((a, b) => b.urgency + (b.store.drillable ? 0.04 : 0) - (a.urgency + (a.store.drillable ? 0.04 : 0))).slice(0, limit);
}

export function groupBy<T extends string>(nodes: StoreNode[], key: (n: StoreNode) => T) {
  const m = new Map<T, StoreNode[]>();
  for (const n of nodes) {
    const k = key(n);
    const list = m.get(k);
    if (list) list.push(n);
    else m.set(k, [n]);
  }
  return m;
}

/** Zones a store actually has, for anything that iterates the twin. */
export const zoneIdsFor = (store: StoreConfig) => zonesFor(store).map((z) => z.id);
