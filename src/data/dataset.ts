import type { StoreConfig } from '../config/types';
import { ALL_STORES, MARKETS, REGIONS, AREAS, FEATURES, matchesFilters, NO_FILTERS, type StoreFilters } from './stores';
import { KPI_IDS, KPI_META, storeKpis, aggregateValues, dowOf, severity, type KpiId, type StoreNode } from './rollup';

/**
 * The query engine behind every chart. Every store × every day for the
 * last 30 days × every KPI, derived lazily from the same cheap model the
 * map uses. A chart is a small ChartSpec — the shape the agent emits and
 * the UI renders — so a plain-language ask, a filter click and a
 * drill-down all run through one path.
 */

export type Dimension = 'region' | 'market' | 'district' | 'area' | 'layout' | 'store' | 'day';
export type Window = 'today' | '7d' | '30d';
export type ChartKind = 'bar' | 'line' | 'heatmap' | 'table';

export interface Filters {
  region?: string[];
  market?: string[];
  district?: string[];
  store?: string[];
  /** Area type, layout and the service switches. */
  estate?: StoreFilters;
}

export interface ChartSpec {
  title: string;
  chart: ChartKind;
  metric: KpiId;
  /** Second measure for tables. */
  metric2?: KpiId;
  /** Rows / x-axis. */
  groupBy: Dimension;
  /** Columns for heatmaps, split lines for line charts. */
  series?: Dimension;
  filters?: Filters;
  window: Window;
  sort?: 'asc' | 'desc';
  limit?: number;
  /** Store to keep in view and mark in ranked charts. */
  highlightStore?: string;
}

export const DIMENSIONS: Dimension[] = ['region', 'market', 'district', 'area', 'layout', 'store', 'day'];
export const DIM_LABEL: Record<Dimension, string> = { region: 'Region', market: 'Market', district: 'District', area: 'Area type', layout: 'Layout', store: 'Store', day: 'Day' };
export const WINDOW_LABEL: Record<Window, string> = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days' };
export const windowDays = (w: Window) => (w === 'today' ? 1 : w === '7d' ? 7 : 30);

/* ---------- daily values ---------- */

const STORE_INDEX = new Map(ALL_STORES.map((s, i) => [s.id, i]));
const dayCache = new Map<string, Record<KpiId, Float32Array>>();

/** Every store's KPIs for one day, cached per signal set. ~20 ms to build for the estate. */
function dayFrame(dayOffset: number, scenarios: string[]): Record<KpiId, Float32Array> {
  const key = `${dayOffset}|${[...scenarios].sort().join('+')}`;
  let f = dayCache.get(key);
  if (f) return f;
  f = Object.fromEntries(KPI_IDS.map((k) => [k, new Float32Array(ALL_STORES.length)])) as Record<KpiId, Float32Array>;
  ALL_STORES.forEach((s, i) => {
    const k = storeKpis(s, 17, scenarios, dayOffset);
    for (const id of KPI_IDS) f![id][i] = k[id];
  });
  dayCache.set(key, f);
  return f;
}

/** One KPI for a set of stores on one day. Small sets are computed directly; large sets share the day frame. */
function dayValues(stores: StoreConfig[], metric: KpiId, dayOffset: number, scenarios: string[], nodesById?: Map<string, StoreNode>): number[] {
  if (dayOffset === 0 && nodesById) return stores.map((s) => nodesById.get(s.id)?.kpis[metric] ?? NaN);
  if (stores.length <= 500) return stores.map((s) => storeKpis(s, 17, scenarios, dayOffset)[metric]);
  const f = dayFrame(dayOffset, scenarios);
  return stores.map((s) => f[metric][STORE_INDEX.get(s.id)!]);
}

export function matches(s: StoreConfig, f?: Filters) {
  if (!f) return true;
  if (f.region?.length && !f.region.includes(s.region)) return false;
  if (f.market?.length && !f.market.includes(s.market)) return false;
  if (f.district?.length && !f.district.includes(s.district)) return false;
  if (f.store?.length && !f.store.includes(s.id)) return false;
  if (f.estate && !matchesFilters(s, f.estate)) return false;
  return true;
}
export const storesFor = (f?: Filters) => ALL_STORES.filter((s) => matches(s, f));
export const dimValue = (s: StoreConfig, d: Dimension) => (d === 'store' ? s.name : d === 'day' ? 'today' : d === 'layout' ? (s.layout === 'N/S' ? 'N/S aisles' : 'Drive aisle') : (s[d] as string));

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function dayLabel(dayOffset: number, days: number, today = new Date()) {
  const dt = new Date(today);
  dt.setDate(dt.getDate() + dayOffset);
  return days <= 7 ? DOW[dt.getDay()] : `${dt.getMonth() + 1}/${dt.getDate()}`;
}

/** Aggregate one KPI for a set of stores over a window. */
export function measure(metric: KpiId, stores: StoreConfig[], window: Window, scenarios: string[], nodesById?: Map<string, StoreNode>) {
  const meta = KPI_META[metric];
  const days = windowDays(window);
  let sum = 0;
  let n = 0;
  for (let d = -(days - 1); d <= 0; d++) {
    const v = aggregateValues(meta, dayValues(stores, metric, d, scenarios, nodesById));
    if (!Number.isNaN(v)) {
      sum += v;
      n++;
    }
  }
  return n ? sum / n : NaN;
}

export interface TrendPt {
  day: number;
  label: string;
  value: number;
}

/** Daily series of a KPI for a set of stores, oldest first. Sums are shown per store so scopes compare. */
export function kpiTrend(metric: KpiId, stores: StoreConfig[], days: number, scenarios: string[], nodesById?: Map<string, StoreNode>): TrendPt[] {
  const meta = KPI_META[metric];
  const out: TrendPt[] = [];
  for (let d = -(days - 1); d <= 0; d++) {
    const vals = dayValues(stores, metric, d, scenarios, nodesById);
    let v = aggregateValues(meta, vals);
    if (meta.agg === 'sum') v /= Math.max(1, vals.filter((x) => !Number.isNaN(x)).length);
    out.push({ day: d, label: dayLabel(d, days), value: v });
  }
  return out;
}

/** Mean of a KPI by day of week over the last four weeks. */
export function dowPattern(metric: KpiId, stores: StoreConfig[], scenarios: string[]): { dow: number; label: string; value: number }[] {
  const pts = kpiTrend(metric, stores, 28, []);
  void scenarios;
  const sums = Array.from({ length: 7 }, () => ({ s: 0, n: 0 }));
  for (const p of pts) {
    if (Number.isNaN(p.value)) continue;
    const d = dowOf(p.day);
    sums[d].s += p.value;
    sums[d].n++;
  }
  return [1, 2, 3, 4, 5, 6, 0].map((d) => ({ dow: d, label: DOW[d], value: sums[d].n ? sums[d].s / sums[d].n : NaN }));
}

/* ---------- explore: one measure, split, compared and trended ---------- */

export const TREND_DAYS = 30;
/** What the change column compares, per window. */
export const DELTA_LABEL: Record<Window, string> = { today: 'vs. a week ago', '7d': 'vs. the 7 days before', '30d': 'from the first week to the last' };

const meanOf = (a: number[]) => {
  let sum = 0;
  let n = 0;
  for (const v of a)
    if (!Number.isNaN(v)) {
      sum += v;
      n++;
    }
  return n ? sum / n : NaN;
};

/**
 * Daily per-store series for several groups at once, oldest first. A large
 * selection shares the cached day frames; a small one is computed directly.
 * With `nodesById`, the last point is the live reading, so it matches the map.
 */
export function groupSeries(metric: KpiId, groups: StoreConfig[][], days: number, scenarios: string[], nodesById?: Map<string, StoreNode>): number[][] {
  const total = groups.reduce((a, g) => a + g.length, 0);
  const frames = total > 500;
  const out: number[][] = groups.map(() => []);
  for (let d = -(days - 1); d <= 0; d++) {
    const f = frames && !(d === 0 && nodesById) ? dayFrame(d, scenarios)[metric] : null;
    groups.forEach((list, gi) => {
      let sum = 0;
      let n = 0;
      for (const s of list) {
        const v = d === 0 && nodesById ? (nodesById.get(s.id)?.kpis[metric] ?? NaN) : f ? f[STORE_INDEX.get(s.id)!] : storeKpis(s, 17, scenarios, d)[metric];
        if (Number.isNaN(v)) continue;
        sum += v;
        n++;
      }
      // Always per store, so groups of different sizes compare.
      out[gi].push(n ? sum / n : NaN);
    });
  }
  return out;
}

/** The headline value for a window and its change against the like-for-like period before. */
export function windowRead(series: number[], window: Window): { value: number; delta: number } {
  const n = series.length;
  if (window === 'today') return { value: series[n - 1], delta: series[n - 1] - series[Math.max(0, n - 8)] };
  if (window === '7d') {
    const value = meanOf(series.slice(-7));
    return { value, delta: value - meanOf(series.slice(-14, -7)) };
  }
  return { value: meanOf(series), delta: meanOf(series.slice(-7)) - meanOf(series.slice(0, 7)) };
}

export interface ExploreRow {
  key: string;
  label: string;
  /** Per-store value over the window. */
  value: number;
  delta: number;
  /** Last 30 days, oldest first. */
  spark: number[];
  /** Stores that report this measure. */
  stores: number;
  /** Of those, how many are past the threshold right now. */
  over: number;
  storeId?: string;
  sub?: string;
}

/** One row per group of `dim`, each with its value, its change and its 30-day run. Unsorted. */
export function exploreRows(metric: KpiId, stores: StoreConfig[], dim: Dimension, window: Window, scenarios: string[], nodesById: Map<string, StoreNode>): ExploreRow[] {
  const meta = KPI_META[metric];
  const m = new Map<string, StoreConfig[]>();
  for (const s of stores) {
    if (Number.isNaN(nodesById.get(s.id)?.kpis[metric] ?? NaN)) continue; // not offered here
    const k = dim === 'store' ? s.id : dimValue(s, dim);
    const list = m.get(k);
    if (list) list.push(s);
    else m.set(k, [s]);
  }
  const keys = [...m.keys()];
  const series = groupSeries(metric, keys.map((k) => m.get(k)!), TREND_DAYS, scenarios, nodesById);
  return keys.map((k, i) => {
    const list = m.get(k)!;
    const { value, delta } = windowRead(series[i], window);
    const one = dim === 'store' ? list[0] : undefined;
    return { key: k, label: one ? one.name : k, value, delta, spark: series[i], stores: list.length, over: list.filter((s) => severity(meta, nodesById.get(s.id)?.kpis[metric] ?? NaN) > 0).length, storeId: one?.id, sub: one ? `#${one.number} · ${one.district}` : undefined };
  });
}

/** Day labels for the last `days` days, oldest first. */
export const dayLabels = (days: number) => Array.from({ length: days }, (_, i) => dayLabel(i - (days - 1), days));

/* ---------- query ---------- */

export interface Row {
  key: string;
  label: string;
  value: number;
  value2?: number;
  stores: number;
  /** Share of stores past the warn threshold (today). */
  flagged?: number;
  /** For store rows: the id, so the UI can open the twin. */
  storeId?: string;
  highlight?: boolean;
  rankNote?: string;
}
export interface Series {
  key: string;
  points: { label: string; value: number }[];
}
export interface HeatCell {
  row: string;
  col: string;
  value: number;
  n: number;
}
export interface QueryResult {
  spec: ChartSpec;
  rows: Row[];
  series: Series[];
  heat: { rows: string[]; cols: string[]; cells: HeatCell[] };
  storeCount: number;
}

export function runQuery(spec: ChartSpec, scenarios: string[], nodes: StoreNode[]): QueryResult {
  const nodesById = new Map(nodes.map((n) => [n.store.id, n]));
  const stores = storesFor(spec.filters);
  const meta = KPI_META[spec.metric];
  const res: QueryResult = { spec, rows: [], series: [], heat: { rows: [], cols: [], cells: [] }, storeCount: stores.length };
  const perStore = (v: number, n: number) => (meta.agg === 'sum' ? v / Math.max(1, n) : v);

  const groups = (dim: Dimension) => {
    const m = new Map<string, StoreConfig[]>();
    for (const s of stores) {
      const k = dimValue(s, dim);
      const list = m.get(k);
      if (list) list.push(s);
      else m.set(k, [s]);
    }
    return m;
  };

  if (spec.chart === 'line' || spec.groupBy === 'day') {
    const days = Math.max(7, windowDays(spec.window === 'today' ? '7d' : spec.window));
    const splitDim = spec.series && spec.series !== 'day' ? spec.series : null;
    let splits: [string, StoreConfig[]][] = splitDim ? [...groups(splitDim).entries()] : [['All', stores]];
    // Too many lines is no chart: keep the largest groups.
    splits = splits.sort((a, b) => b[1].length - a[1].length).slice(0, 6);
    for (const [key, list] of splits) res.series.push({ key: splitDim ? key : meta.short, points: kpiTrend(spec.metric, list, days, scenarios, nodesById).map((p) => ({ label: p.label, value: p.value })) });
    return res;
  }

  if (spec.chart === 'heatmap') {
    const colDim: Dimension = spec.series ?? 'day';
    const rowGroups = groups(spec.groupBy);
    let rows = [...rowGroups.keys()];
    if (colDim === 'day') {
      const days = windowDays(spec.window === 'today' ? '7d' : spec.window);
      const cols: string[] = [];
      for (let d = -(days - 1); d <= 0; d++) cols.push(dayLabel(d, days));
      for (const r of rows) {
        const list = rowGroups.get(r)!;
        for (let d = -(days - 1); d <= 0; d++) res.heat.cells.push({ row: r, col: dayLabel(d, days), value: perStore(aggregateValues(meta, dayValues(list, spec.metric, d, scenarios, nodesById)), list.length), n: list.length });
      }
      res.heat.cols = cols;
    } else {
      const cols = [...new Set(stores.map((s) => dimValue(s, colDim)))];
      for (const r of rows)
        for (const c of cols) {
          const list = rowGroups.get(r)!.filter((s) => dimValue(s, colDim) === c);
          if (!list.length) continue;
          res.heat.cells.push({ row: r, col: c, value: perStore(measure(spec.metric, list, spec.window, scenarios, nodesById), list.length), n: list.length });
        }
      res.heat.cols = cols;
    }
    const mean = (r: string) => {
      const cs = res.heat.cells.filter((c) => c.row === r && !Number.isNaN(c.value));
      return cs.reduce((a, c) => a + c.value, 0) / Math.max(1, cs.length);
    };
    const dir = spec.sort ?? (meta.better === 'high' ? 'asc' : 'desc');
    rows = rows.sort((a, b) => (dir === 'asc' ? mean(a) - mean(b) : mean(b) - mean(a)));
    res.heat.rows = spec.limit ? rows.slice(0, spec.limit) : rows.slice(0, 14);
    return res;
  }

  // bar / table
  for (const [key, list] of groups(spec.groupBy)) {
    const value = perStore(measure(spec.metric, list, spec.window, scenarios, nodesById), list.length);
    if (Number.isNaN(value)) continue;
    const m2 = spec.metric2 ? KPI_META[spec.metric2] : null;
    const value2 = spec.metric2 ? measure(spec.metric2, list, spec.window, scenarios, nodesById) / (m2!.agg === 'sum' ? list.length : 1) : undefined;
    const flagged = list.filter((s) => severity(meta, nodesById.get(s.id)?.kpis[spec.metric] ?? NaN) > 0).length / list.length;
    const one = spec.groupBy === 'store' ? list[0] : undefined;
    res.rows.push({ key, label: key, value, value2, stores: list.length, flagged, storeId: one?.id, highlight: !!one && one.id === spec.highlightStore });
  }
  const dir = spec.sort ?? (meta.better === 'high' ? 'asc' : 'desc'); // default: worst first
  res.rows.sort((a, b) => (dir === 'asc' ? a.value - b.value : b.value - a.value));
  if (spec.limit) {
    const me = spec.highlightStore ? res.rows.findIndex((r) => r.storeId === spec.highlightStore) : -1;
    const top = res.rows.slice(0, spec.limit);
    if (me >= spec.limit) top.splice(top.length - 1, 1, { ...res.rows[me], rankNote: `#${me + 1} of ${res.rows.length}` });
    res.rows = top;
  }
  return res;
}

/* ---------- plain-language asks ---------- */

const METRIC_WORDS: [RegExp, KpiId][] = [
  [/locked.*(respon|wait|time|how long)|respon.*locked|colleague respon/i, 'lockedResp'],
  [/locked|case|behind glass/i, 'lockedConv'],
  [/end.?cap/i, 'endcapOsa'],
  [/empty|facing/i, 'oosFacings'],
  [/out.of.stock|oos|availab|on.shelf|in.stock/i, 'osa'],
  [/sign|tag|price label/i, 'signage'],
  [/time in store|visit length|how long.*in store/i, 'timeInStore'],
  [/self.?checkout|sco\b/i, 'waitSco'],
  [/drive.?(thru|through)/i, 'waitDrive'],
  [/photo/i, 'waitPhoto'],
  [/pharmacy|rx\b|prescription|pick.?up/i, 'waitRx'],
  [/checkout|register|front.?end|wait|queue|line\b/i, 'waitFront'],
  [/traffic|footfall|door|entries|visits/i, 'traffic'],
  [/reset|seasonal set/i, 'reset'],
  [/clean|spill|trash|condition|tidy/i, 'clean'],
  [/engag|conversion|basket|dwell|approach|category/i, 'catConv'],
];

export function parseAsk(q: string, base: ChartSpec): ChartSpec {
  const s = q.toLowerCase();
  const estate: StoreFilters = { area: [...(base.filters?.estate?.area ?? [])], layout: [...(base.filters?.estate?.layout ?? [])], features: { ...(base.filters?.estate?.features ?? {}) } };
  const spec: ChartSpec = { ...base, filters: { ...(base.filters ?? {}), estate }, title: q.trim().replace(/\?$/, '') };
  for (const [re, id] of METRIC_WORDS)
    if (re.test(s)) {
      spec.metric = id;
      break;
    }

  if (/trend|over time|daily|by day|last \d+ days|this month|this week/.test(s)) {
    spec.chart = 'line';
    spec.groupBy = 'day';
  } else if (/heat ?map|matrix/.test(s)) spec.chart = 'heatmap';
  else if (/table|list\b/.test(s)) spec.chart = 'table';
  else spec.chart = 'bar';

  const by = s.match(/\bby (region|market|metro|city|district|area type|area|urban|layout|store)/);
  if (by) {
    const d = by[1];
    const dim: Dimension = d === 'metro' || d === 'city' ? 'market' : d === 'area type' || d === 'urban' ? 'area' : (d as Dimension);
    if (spec.chart === 'line') spec.series = dim;
    else spec.groupBy = dim;
  }

  if (/30 days|month/.test(s)) spec.window = '30d';
  else if (/7 days|week/.test(s)) spec.window = '7d';
  else if (/today|right now|\bnow\b/.test(s)) spec.window = 'today';
  else if (spec.chart === 'line') spec.window = '30d';

  const n = s.match(/(bottom|worst|top|best|lowest|highest|longest|shortest|slowest|fastest)\s*(\d+)?/);
  if (n) {
    const better = KPI_META[spec.metric].better;
    const word = n[1];
    const wantsWorst = word === 'bottom' || word === 'worst' || ((word === 'longest' || word === 'slowest' || word === 'highest') && better === 'low') || ((word === 'lowest' || word === 'shortest') && better === 'high');
    spec.sort = wantsWorst === (better === 'high') ? 'asc' : 'desc';
    spec.limit = n[2] ? Number(n[2]) : 10;
    if (spec.chart === 'bar' && !by) spec.groupBy = /market|metro|cit/.test(s) ? 'market' : /district/.test(s) ? 'district' : /region/.test(s) ? 'region' : 'store';
  }

  const f = spec.filters!;
  for (const r of REGIONS) if (s.includes(r.toLowerCase())) f.region = [r];
  for (const m of MARKETS) if (s.includes(m.name.toLowerCase()) && !REGIONS.some((r) => r.toLowerCase() === m.name.toLowerCase())) f.market = [m.name];
  // Store filters, in the client's own words.
  if (!by || by[1] !== 'area') for (const a of AREAS) if (new RegExp(`\\b${a.toLowerCase()}\\b`).test(s) && !estate.area.includes(a)) estate.area.push(a);
  if (/drive aisle/.test(s)) estate.layout = ['Drive aisle'];
  else if (/\bn\/?s\b|north.south/.test(s)) estate.layout = ['N/S'];
  if (/in.?target|inside target/.test(s)) estate.features.inTarget = !/not in.?target|outside target|excluding target/.test(s);
  if (/multi.?level|two.?level|2.?level/.test(s)) estate.features.multiLevel = true;
  if (/minute.?clinic|clinic/.test(s)) estate.features.minuteClinic = true;
  if (/drive.?(thru|through)/.test(s) && spec.metric !== 'waitDrive') estate.features.driveThru = !/(no|without) drive/.test(s);
  if (/24.?(hour|hr|h\b)|open all night/.test(s)) estate.features.open24 = true;
  if (/photo lab/.test(s) || (/photo/.test(s) && spec.metric !== 'waitPhoto')) estate.features.photoLab = true;
  if (spec.chart === 'heatmap' && !spec.series) spec.series = 'day';
  if (spec.chart === 'heatmap' && spec.window === 'today') spec.window = '7d';
  return spec;
}

/** Agent output is untrusted: clamp it to the vocabulary the UI renders. */
export function validateSpec(raw: unknown, fallback: ChartSpec): ChartSpec {
  const o = (raw ?? {}) as Record<string, unknown>;
  const inList = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
  const listOf = (v: unknown, allowed: string[]) => (Array.isArray(v) ? v.map(String).filter((x) => allowed.includes(x)) : undefined);
  const f = (o.filters ?? {}) as Record<string, unknown>;
  const fe = (f.estate ?? {}) as Record<string, unknown>;
  const feats: StoreFilters['features'] = {};
  for (const ft of FEATURES) if (typeof (fe.features as Record<string, unknown> | undefined)?.[ft.key] === 'boolean') feats[ft.key] = (fe.features as Record<string, boolean>)[ft.key];
  const estate: StoreFilters = { area: (listOf(fe.area, AREAS) ?? []) as StoreFilters['area'], layout: (listOf(fe.layout, ['N/S', 'Drive aisle']) ?? []) as StoreFilters['layout'], features: feats };
  const filters: Filters = { region: listOf(f.region, REGIONS), market: listOf(f.market, MARKETS.map((m) => m.name)), estate: { ...NO_FILTERS, ...estate } };
  const chart = inList(o.chart, ['bar', 'line', 'heatmap', 'table'] as const, fallback.chart);
  const metric = inList(o.metric, KPI_IDS, fallback.metric);
  return {
    title: typeof o.title === 'string' ? o.title : fallback.title,
    chart,
    metric,
    metric2: o.metric2 && o.metric2 !== metric ? inList(o.metric2, KPI_IDS, metric) : undefined,
    groupBy: inList(o.groupBy, DIMENSIONS, chart === 'line' ? 'day' : fallback.groupBy),
    series: o.series ? inList(o.series, DIMENSIONS, 'day') : undefined,
    filters,
    window: inList(o.window, ['today', '7d', '30d'] as const, fallback.window),
    sort: o.sort === 'asc' || o.sort === 'desc' ? o.sort : undefined,
    limit: typeof o.limit === 'number' && o.limit > 0 ? Math.min(50, Math.round(o.limit)) : undefined,
  };
}

/** Compact schema description sent to the agent so its spec lands in the vocabulary we render. */
export function schemaForAgent() {
  return {
    metrics: KPI_IDS.map((k) => ({ id: k, label: KPI_META[k].label, unit: KPI_META[k].unit, better: KPI_META[k].better })),
    dimensions: DIMENSIONS,
    charts: ['bar', 'line', 'heatmap', 'table'],
    windows: ['today', '7d', '30d'],
    regions: REGIONS,
    estateFilters: { area: AREAS, layout: ['N/S', 'Drive aisle'], features: FEATURES.map((f) => f.key) },
    markets: MARKETS.filter((m) => m.count >= 60).map((m) => m.name),
  };
}

export const SUGGESTED_ASKS = [
  'Locked-case response time by area type',
  'Worst 10 districts by pharmacy wait',
  'On-shelf availability trend by region over the last 30 days',
  'Self-checkout wait in 24-hour urban stores by region',
  'Signage compliance heatmap by region',
  'Store condition score in stores with MinuteClinic by market, worst 12',
];
