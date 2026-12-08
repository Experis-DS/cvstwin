import { noise1 } from './rng';
import { KPI_META, aggregateValues, type KpiId, type StoreNode } from './rollup';
import { personFor, type Person } from './people';
import { ALL_STORES, matchesFilters, describeFilters, type StoreFilters } from './stores';
import type { StoreConfig } from '../config/types';

/**
 * Test versus control. A test is a change made in some stores and not in
 * others; the twin already measures both groups every day, so the read is
 * a difference-in-differences on a KPI the estate tracks anyway: the gap
 * between test and matched control after the change, minus the gap before.
 */

export interface Experiment {
  id: string;
  name: string;
  /** The question in plain words. */
  question: string;
  /** What changes in the test stores. */
  change: string;
  status: 'Running' | 'Complete' | 'Draft';
  kpi: KpiId;
  secondary: KpiId[];
  started: string;
  /** Planned length and how far in, in days. */
  days: number;
  dayNow: number;
  testLabel: string;
  testN: number;
  controlN: number;
  /** The effect the synthetic data carries, in KPI units (signed). */
  effect: number;
  /** Day-to-day noise of the group mean, in KPI units. */
  noise: number;
  /** Baseline level of the KPI in these stores. */
  base: number;
  owner: Person;
  /** Where in the twin the change is visible. */
  zoneId: string;
}

export const EXPERIMENTS: Experiment[] = [
  { id: 'callbutton', name: 'Call button with a 60-second promise', question: 'Does a call button with a visible countdown get more locked product into baskets?', change: 'Call button and countdown screen on every locked case; the nearest handheld is paged.', status: 'Running', kpi: 'lockedConv', secondary: ['lockedResp', 'timeInStore'], started: 'Nov 17', days: 42, dayNow: 21, testLabel: 'Urban stores with 5+ locked cases', testN: 120, controlN: 120, effect: 7.8, noise: 1.5, base: 54.2, owner: personFor('assetProtection', null, { district: 'Headquarters · Asset protection' }), zoneId: 'locked' },
  { id: 'unlockrazors', name: 'Razors and blades out from behind glass', question: 'In low-shrink stores, does unlocking razors sell more than it loses?', change: 'Razor and blade cases replaced with open pegs and a shelf camera.', status: 'Complete', kpi: 'lockedConv', secondary: ['lockedResp', 'catConv'], started: 'Oct 5', days: 42, dayNow: 42, testLabel: 'Suburban and rural stores, lowest shrink third', testN: 60, controlN: 60, effect: 13.6, noise: 2.1, base: 60.1, owner: personFor('assetProtection', null, { district: 'Headquarters · Asset protection' }), zoneId: 'locked' },
  { id: 'scohost', name: 'A host at self-checkout, 4 to 7pm', question: 'Does a dedicated host cut self-checkout waits enough to pay for the hours?', change: 'One colleague stationed at self-checkout on weekday evenings.', status: 'Running', kpi: 'waitSco', secondary: ['waitFront', 'timeInStore'], started: 'Nov 24', days: 28, dayNow: 14, testLabel: 'Stores with 4+ self-checkouts', testN: 80, controlN: 80, effect: -0.7, noise: 0.16, base: 2.4, owner: personFor('insightsLead'), zoneId: 'checkout' },
  { id: 'seasonaldrive', name: 'Seasonal on the drive aisle', question: 'Does moving the seasonal set from the back wall to the drive aisle lift engagement?', change: 'Seasonal bays relocated to the first two gondola ends on the drive aisle.', status: 'Complete', kpi: 'catConv', secondary: ['traffic', 'timeInStore'], started: 'Oct 19', days: 35, dayNow: 35, testLabel: 'Drive-aisle stores', testN: 90, controlN: 90, effect: 0.1, noise: 0.9, base: 41.8, owner: personFor('merchLead'), zoneId: 'seasonal' },
  { id: 'shelfedge', name: 'Two-hour gap alerts from shelf-edge cameras', question: 'Do gap alerts within two hours raise on-shelf availability?', change: 'Shelf-edge cameras in health aisles; gaps open two hours raise a task.', status: 'Running', kpi: 'osa', secondary: ['oosFacings', 'catConv'], started: 'Nov 30', days: 42, dayNow: 9, testLabel: 'Stores with drive-thru, medium and large', testN: 150, controlN: 150, effect: 0.9, noise: 1.1, base: 95.7, owner: personFor('merchLead'), zoneId: 'aisles' },
];

export const experimentById = (id: string) => EXPERIMENTS.find((e) => e.id === id);

export interface ExpPoint {
  day: number;
  label: string;
  test: number;
  control: number;
}

const PRE = 14;

/** Daily group means: fourteen days before the change, then every day since. */
export function experimentSeries(e: Experiment): ExpPoint[] {
  const out: ExpPoint[] = [];
  for (let d = -PRE; d <= e.dayNow; d++) {
    const shared = noise1(`${e.id}:sh:${d}`) * e.noise * 0.9; // weather, weekday: both groups move together
    const ramp = d <= 0 ? 0 : Math.min(1, d / 8); // the change takes a week to bed in
    const control = e.base + shared + noise1(`${e.id}:c:${d}`) * e.noise * 0.45;
    const test = e.base + shared + noise1(`${e.id}:t:${d}`) * e.noise * 0.45 + e.effect * ramp + (d <= 0 ? noise1(`${e.id}:pre`) * e.noise * 0.2 : 0);
    out.push({ day: d, label: d === 0 ? 'Start' : d < 0 ? `${d}` : `+${d}`, test, control });
  }
  return out;
}

export interface ExpRead {
  /** Difference-in-differences, KPI units. */
  lift: number;
  liftPct: number;
  lo: number;
  hi: number;
  p: number;
  significant: boolean;
  /** Is the direction the good one for this KPI? */
  favourable: boolean;
  verdict: string;
  preGap: number;
  postGap: number;
}

function normalCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

export function experimentRead(e: Experiment, series = experimentSeries(e)): ExpRead {
  const pre = series.filter((p) => p.day <= 0);
  const post = series.filter((p) => p.day > 0);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const preGap = mean(pre.map((p) => p.test - p.control));
  const postGap = mean(post.map((p) => p.test - p.control));
  const lift = post.length ? postGap - preGap : 0;
  const gaps = post.map((p) => p.test - p.control);
  const sd = Math.sqrt(mean(gaps.map((g) => (g - postGap) ** 2))) || e.noise * 0.6;
  // Daily gaps are autocorrelated; a third of the days count as independent reads.
  const se = sd / Math.sqrt(Math.max(1, post.length / 3)) + e.noise * 0.12;
  const z = lift / se;
  const p = Math.min(1, 2 * (1 - normalCdf(Math.abs(z))));
  const meta = KPI_META[e.kpi];
  const favourable = meta.better === 'high' ? lift > 0 : lift < 0;
  const significant = p < 0.05 && post.length >= 7;
  const verdict = !post.length ? 'Not started' : significant ? (favourable ? 'Working' : 'Hurting') : e.status === 'Complete' ? 'No clear effect' : 'Too early to call';
  return { lift, liftPct: (lift / e.base) * 100, lo: lift - 1.96 * se, hi: lift + 1.96 * se, p, significant, favourable, verdict, preGap, postGap };
}

/* ---------- building a new test ---------- */

export interface MatchSummary {
  test: StoreConfig[];
  control: StoreConfig[];
  /** Baseline balance on the test KPI and on traffic: test mean, control mean. */
  balance: { label: string; test: number; control: number; unit: string }[];
  describe: string;
}

/**
 * Pick test stores from a filter and match each to a control: same region
 * and area type, nearest on the KPI's current level, not in the filter
 * (or, when the filter covers everything, the other half of the pool).
 */
export function matchControls(filters: StoreFilters, kpi: KpiId, nodes: StoreNode[], size: number): MatchSummary {
  const byId = new Map(nodes.map((n) => [n.store.id, n]));
  const reporting = (s: StoreConfig) => !Number.isNaN(byId.get(s.id)?.kpis[kpi] ?? NaN);
  const pool = ALL_STORES.filter((s) => matchesFilters(s, filters) && reporting(s));
  const outside = ALL_STORES.filter((s) => !matchesFilters(s, filters) && reporting(s));
  // Deterministic sample of the pool.
  const ranked = [...pool].sort((a, b) => noise1(`pick:${a.id}`) - noise1(`pick:${b.id}`));
  const split = outside.length < size;
  const test = ranked.slice(0, Math.min(size, split ? Math.floor(ranked.length / 2) : ranked.length));
  const candidates = split ? ranked.slice(test.length) : outside;
  const buckets = new Map<string, StoreConfig[]>();
  for (const c of candidates) {
    const k = `${c.region}|${c.area}`;
    const l = buckets.get(k);
    if (l) l.push(c);
    else buckets.set(k, [c]);
  }
  for (const l of buckets.values()) l.sort((a, b) => (byId.get(a.id)?.kpis[kpi] ?? 0) - (byId.get(b.id)?.kpis[kpi] ?? 0));
  const control: StoreConfig[] = [];
  const used = new Set<string>();
  for (const t of test) {
    const l = buckets.get(`${t.region}|${t.area}`) ?? candidates;
    const target = byId.get(t.id)?.kpis[kpi] ?? 0;
    // Binary search for the nearest KPI level, then walk outward to an unused store.
    let lo = 0;
    let hi = l.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((byId.get(l[mid].id)?.kpis[kpi] ?? 0) < target) lo = mid + 1;
      else hi = mid;
    }
    for (let step = 0; step < l.length; step++) {
      const a = l[lo + step];
      const b = l[lo - step];
      const pick = a && !used.has(a.id) ? a : b && !used.has(b.id) ? b : null;
      if (pick) {
        used.add(pick.id);
        control.push(pick);
        break;
      }
    }
  }
  const mean = (list: StoreConfig[], k: KpiId) =>
    aggregateValues(
      { ...KPI_META[k], agg: 'mean' },
      list.map((s) => byId.get(s.id)?.kpis[k] ?? NaN),
    );
  const share = (list: StoreConfig[], f: (s: StoreConfig) => boolean) => (list.length ? (list.filter(f).length / list.length) * 100 : 0);
  const meta = KPI_META[kpi];
  return {
    test,
    control,
    balance: [
      { label: meta.label, test: mean(test, kpi), control: mean(control, kpi), unit: meta.unit === '%' ? '%' : ` ${meta.unit}` },
      { label: 'Traffic vs. forecast', test: mean(test, 'traffic'), control: mean(control, 'traffic'), unit: '%' },
      { label: 'Urban share', test: share(test, (s) => s.area === 'Urban'), control: share(control, (s) => s.area === 'Urban'), unit: '%' },
      { label: 'Large-format share', test: share(test, (s) => s.template.footprint === 'L'), control: share(control, (s) => s.template.footprint === 'L'), unit: '%' },
    ],
    describe: describeFilters(filters) || 'All stores',
  };
}
