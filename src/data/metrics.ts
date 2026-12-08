import zonesJson from '../config/zones.json';
import scenariosJson from '../config/scenarios.json';
import type { MetricConfig, ScenarioConfig, StoreConfig, ZoneConfig } from '../config/types';
import { clamp, gaussianBump, smoothNoise } from './rng';

export const ZONES = zonesJson as unknown as ZoneConfig[];
export const SCENARIOS = scenariosJson as unknown as ScenarioConfig[];
export const zoneById = (id: string) => ZONES.find((z) => z.id === id)!;

/** Front-store day shown on the scrubber (24-hour stores keep trading; the day's shape is what the twin shows). */
export const OPEN_HOUR = 7;
export const CLOSE_HOUR = 22;

export interface MetricValue {
  id: string;
  label: string;
  unit: MetricConfig['unit'];
  value: number;
  display: string;
  /** 0 good … 1 alert. */
  severity: number;
  better: MetricConfig['better'];
  role?: MetricConfig['role'];
  /** Estate KPI this metric feeds, if any. */
  kpi?: string;
}

export interface ZoneSnapshot {
  zoneId: string;
  metrics: MetricValue[];
  byId: Record<string, MetricValue>;
  /** 0 calm … 1 alert. Drives ring cadence. */
  urgency: number;
  /** Ids of scenarios that changed this zone. */
  scenarioHits: string[];
}

export interface Context {
  store: StoreConfig;
  /** Fractional hour within the store day. */
  hour: number;
  /** 0 = today, -1 = yesterday … */
  dayOffset?: number;
  scenarios: string[];
  /** Live tick counter for small jitter; omit for trend queries. */
  tick?: number;
}

export function activeScenariosFor(store: StoreConfig, ids: string[]) {
  return SCENARIOS.filter((s) => ids.includes(s.id) && (!s.markets || s.markets.includes(store.market)) && (!s.regions || s.regions.includes(store.region)));
}

/** Zones present in a store: a zone tied to services (photo, clinic) is absent where the store has none of them. */
export function zonesFor(store: StoreConfig): ZoneConfig[] {
  return ZONES.filter((z) => (!z.requiresAny || z.requiresAny.some((f) => store.features[f])) && !z.excludeIf?.some((f) => store.features[f]));
}
/** Metrics present in a store for a zone (drive-thru wait only where there is a lane, and so on). */
export function metricsFor(zone: ZoneConfig, store: StoreConfig): MetricConfig[] {
  return zone.metrics.filter((m) => !m.requires || store.features[m.requires]);
}

export function format(value: number, unit: MetricConfig['unit'], decimals = 0): string {
  const n = value.toFixed(decimals);
  switch (unit) {
    case '%':
      return `${n}%`;
    case '$':
      return `$${Number(n).toLocaleString('en-US', { maximumFractionDigits: decimals })}`;
    case 'min':
      return `${n} min`;
    case '/hr':
      return `${n}/hr`;
    case 'hr':
      return `${n} hr`;
    case 'd':
      return `${n} d`;
    case 's':
      return `${n} s`;
    case 'x':
      return `${n}×`;
    case 'pts':
      return `${n} pts`;
    default:
      return n;
  }
}

function rawCurve(m: MetricConfig, hour: number) {
  const c = m.curve;
  let v = c.base;
  if (c.bumps) for (const [h, a, w] of c.bumps) v += a * gaussianBump(hour, h, w);
  if (c.slope) v += c.slope * (hour - OPEN_HOUR);
  return v;
}

function thresholdGap(m: MetricConfig) {
  if (m.warn !== undefined && m.alert !== undefined) return Math.abs(m.alert - m.warn);
  return Math.abs(m.curve.base) * 0.25 || 1;
}

export function metricValue(m: MetricConfig, ctx: Context, active: ScenarioConfig[]): number {
  const { store, hour, dayOffset = 0 } = ctx;
  const key = `${store.id}:${m.id}:d${dayOffset}`;
  let v = rawCurve(m, hour);

  // Story bias — the store's operational narrative pushes specific metrics.
  if (m.storyBias) {
    let effect = 0;
    for (const [k, b] of Object.entries(m.storyBias)) effect += b * (store.story[k] ?? 0);
    // Stories build through the evening peak so the day has a shape.
    const ramp = 0.55 + 0.45 * gaussianBump(hour, 17.5, 4);
    v += effect * 1.5 * thresholdGap(m) * ramp;
  }

  // Scenarios — multiplicative demand / condition shifts.
  for (const s of active) {
    const mult = m.scenario?.[s.id];
    if (mult !== undefined) v *= mult;
  }

  // Week-over-week variation and a little live jitter.
  const noiseAmp = (m.curve.noise ?? 0.05) * Math.max(Math.abs(m.curve.base), 1);
  v += smoothNoise(key, hour / 2.5) * noiseAmp;
  if (ctx.tick !== undefined) v += smoothNoise(`${key}:live`, ctx.tick / 2) * noiseAmp * 0.25;

  v = clamp(v, m.curve.min ?? -Infinity, m.curve.max ?? Infinity);
  const d = m.curve.decimals ?? 0;
  return Number(v.toFixed(d));
}

export function severityOf(m: MetricConfig, v: number): number {
  if (m.warn === undefined || m.alert === undefined) return 0;
  // 0 at the warn threshold, 1 at alert; anything better than warn is calm.
  const s = m.better === 'low' ? (v - m.warn) / (m.alert - m.warn) : (m.warn - v) / (m.warn - m.alert);
  return clamp(s, 0, 1);
}

export function zoneSnapshot(zone: ZoneConfig, ctx: Context): ZoneSnapshot {
  const active = activeScenariosFor(ctx.store, ctx.scenarios);
  const metrics: MetricValue[] = metricsFor(zone, ctx.store).map((m) => {
    const value = metricValue(m, ctx, active);
    return {
      id: m.id,
      label: m.label,
      unit: m.unit,
      value,
      display: format(value, m.unit, m.curve.decimals ?? 0),
      severity: severityOf(m, value),
      better: m.better,
      role: m.role,
      kpi: m.kpi,
    };
  });
  const byId = Object.fromEntries(metrics.map((m) => [m.id, m]));
  let urgency = Math.max(0.08, ...metrics.map((m) => m.severity));
  const scenarioHits: string[] = [];
  for (const s of active) {
    const bump = s.urgency[zone.id];
    if (bump) {
      urgency += bump;
      scenarioHits.push(s.id);
    }
  }
  return { zoneId: zone.id, metrics, byId, urgency: clamp(urgency, 0, 1), scenarioHits };
}

export function storeSnapshot(ctx: Context): Record<string, ZoneSnapshot> {
  return Object.fromEntries(zonesFor(ctx.store).map((z) => [z.id, zoneSnapshot(z, ctx)]));
}

/** Store-level health 0..1 (1 = healthy) from zone urgencies. */
export function storeHealth(ctx: Context): number {
  const snaps = storeSnapshot(ctx);
  const worst = Math.max(...Object.values(snaps).map((s) => s.urgency));
  const mean = Object.values(snaps).reduce((a, s) => a + s.urgency, 0) / Math.max(1, Object.keys(snaps).length);
  return clamp(1 - (0.7 * Math.max(0, worst - 0.3) / 0.7 + 0.3 * mean), 0, 1);
}

/* ---------- Trends ---------- */

export interface TrendPoint {
  label: string;
  value: number;
  anomaly: boolean;
}
export interface Trend {
  points: TrendPoint[];
  mean: number;
  sd: number;
}

function stats(vals: number[]) {
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length) || 1e-6;
  return { mean, sd };
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Daily series for the last N days, sampled at the current hour. */
export function dailyTrend(zone: ZoneConfig, metricId: string, ctx: Context, days: number, today = new Date()): Trend {
  const m = zone.metrics.find((x) => x.id === metricId)!;
  const active = activeScenariosFor(ctx.store, ctx.scenarios);
  const vals: number[] = [];
  const labels: string[] = [];
  for (let d = -(days - 1); d <= 0; d++) {
    // Scenarios only shape today/forecast; history is plain.
    const v = metricValue(m, { ...ctx, dayOffset: d, tick: undefined }, d === 0 ? active : []);
    vals.push(v);
    const dt = new Date(today);
    dt.setDate(dt.getDate() + d);
    labels.push(days <= 7 ? DOW[dt.getDay()] : `${dt.getMonth() + 1}/${dt.getDate()}`);
  }
  const { mean, sd } = stats(vals);
  return {
    points: vals.map((v, i) => ({ label: labels[i], value: v, anomaly: Math.abs(v - mean) > 1.6 * sd })),
    mean,
    sd,
  };
}

/** Intraday series for today across open hours (used by the scrubber charts). */
export function intradaySeries(zone: ZoneConfig, metricId: string, ctx: Context, stepHours = 0.5): TrendPoint[] {
  const m = zone.metrics.find((x) => x.id === metricId)!;
  const active = activeScenariosFor(ctx.store, ctx.scenarios);
  const pts: TrendPoint[] = [];
  for (let h = OPEN_HOUR; h <= CLOSE_HOUR; h += stepHours) {
    const v = metricValue(m, { ...ctx, hour: h, tick: undefined }, active);
    pts.push({ label: fmtHour(h), value: v, anomaly: false });
  }
  return pts;
}

export function fmtHour(h: number) {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  const ap = hh >= 12 ? 'pm' : 'am';
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${mm.toString().padStart(2, '0')}${ap}`;
}

/* ---------- Narrative fallback ---------- */

/** Fill {{metric}} and {{metric*1.2}} / {{metric+3}} placeholders from a snapshot. */
export function fillTemplate(tpl: string, snap: ZoneSnapshot): string {
  return tpl.replace(/\{\{([^}]+)\}\}/g, (_, expr: string) => {
    const mt = expr.match(/^(\w+)(?:([*+\-/])([\d.]+))?$/);
    if (!mt) return expr;
    const m = snap.byId[mt[1]];
    if (!m) return expr;
    if (!mt[2]) return m.display;
    const k = Number(mt[3]);
    const v = mt[2] === '*' ? m.value * k : mt[2] === '+' ? m.value + k : mt[2] === '-' ? m.value - k : m.value / k;
    const dec = zoneById(snap.zoneId).metrics.find((x) => x.id === m.id)?.curve.decimals ?? 0;
    return format(v, m.unit, dec);
  });
}
