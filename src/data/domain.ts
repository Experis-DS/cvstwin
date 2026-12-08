import catalog from '../config/catalog.json';
import type { StoreConfig } from '../config/types';
import { ZONES, OPEN_HOUR, CLOSE_HOUR, metricValue, activeScenariosFor, fmtHour, zonesFor, type ZoneSnapshot } from './metrics';
import { clamp, gaussianBump, hashString, noise1, rng, smoothNoise } from './rng';
import { dowOf } from './rollup';

/**
 * What sits behind each zone's headline numbers: the individual locked
 * cases, shelf facings, queues, hours and floor alerts. Everything here is
 * derived from the zone snapshot (so the detail always adds up to the
 * number on the beacon) and is deterministic per store.
 */

export const CATEGORIES = catalog.categories;
export type Category = (typeof CATEGORIES)[number];
export const categoryById = (id: string) => CATEGORIES.find((c) => c.id === id);

/* ---------- aisles & shelves ---------- */

export interface AisleInfo {
  index: number;
  label: string;
  categories: Category[];
}

/** Two categories to an aisle, in catalog order: health first (the layout every store shares), then beauty, then general. */
export function aislesOf(store: StoreConfig): AisleInfo[] {
  return Array.from({ length: store.template.aisles }, (_, i) => ({ index: i, label: `Aisle ${i + 1}`, categories: [CATEGORIES[(i * 2) % CATEGORIES.length], CATEGORIES[(i * 2 + 1) % CATEGORIES.length]] }));
}

export type FacingStatus = 'ok' | 'empty' | 'low' | 'misplaced' | 'tag-missing' | 'tag-wrong' | 'promo-expired' | 'old-set';
export type GapCause = 'backroom' | 'phantom' | 'supply';

export interface Facing {
  id: string;
  row: number;
  col: number;
  sku: string;
  category: string;
  status: FacingStatus;
  /** System on-hand units and units seen in the backroom — the inventory read beside the shelf read. */
  onHand: number;
  backroom: number;
  cause?: GapCause;
  /** Hours since the detector first saw the gap. */
  sinceHr?: number;
  price: string;
  sign: string;
}

export interface ShelfSection {
  zoneId: string;
  index: number;
  label: string;
  subtitle: string;
  rows: number;
  cols: number;
  facings: Facing[];
  /** Share of facings in stock (0..1). */
  availability: number;
  /** Share of facings whose tag or sign is right (0..1). */
  signCompliance: number;
  empty: number;
  signIssues: number;
  /** For end caps and seasonal: the header sign's own state. */
  header?: { text: string; status: 'ok' | 'expired' | 'missing' };
}

export const STATUS_TEXT: Record<FacingStatus, string> = {
  ok: 'in stock, tag correct',
  empty: 'out of stock',
  low: 'low: one facing left',
  misplaced: 'wrong item in slot',
  'tag-missing': 'tag missing',
  'tag-wrong': 'tag shows wrong price',
  'promo-expired': 'promo tag expired',
  'old-set': 'still on previous set',
};
export const CAUSE_TEXT: Record<GapCause, string> = {
  backroom: 'Stock in the backroom: fill from there',
  phantom: 'System shows stock that is not there: correct the count',
  supply: 'None in the building: on order',
};
export const isStockIssue = (s: FacingStatus) => s === 'empty' || s === 'low' || s === 'misplaced' || s === 'old-set';
export const isSignIssue = (s: FacingStatus) => s === 'tag-missing' || s === 'tag-wrong' || s === 'promo-expired';

export function sectionCount(store: StoreConfig, zoneId: string): number {
  const t = store.template;
  switch (zoneId) {
    case 'aisles':
      return t.aisles;
    case 'endcaps':
      return t.endCaps;
    case 'seasonal':
      return t.footprint === 'S' ? 2 : 4;
    case 'locked':
      return t.lockedCases;
    case 'checkout':
      return t.registers + t.selfCheckouts;
    case 'pharmacy':
      return t.rxWindows;
    case 'services':
      return 2;
    default:
      return 1;
  }
}

const price = (r: () => number) => `$${(3 + Math.floor(r() * 22)).toFixed(0)}.${r() < 0.5 ? '99' : r() < 0.5 ? '49' : '79'}`;

/** One shelf section, facing by facing: an aisle bay, an end cap or a seasonal bay. */
export function shelfSection(store: StoreConfig, zoneId: string, index: number, snap: ZoneSnapshot | undefined, scenarios: string[]): ShelfSection {
  const r = rng(`${store.id}:${zoneId}:${index}:shelf`);
  const active = activeScenariosFor(store, scenarios).map((s) => s.id);
  const v = (id: string, fallback: number) => snap?.byId[id]?.value ?? fallback;
  let rows = 4;
  let cols = 4;
  let label = '';
  let subtitle = '';
  let skus: { sku: string; category: string }[] = [];
  let availability = 0.97;
  let signOk = 0.97;
  let header: ShelfSection['header'];
  const stale = v('stale', 0);

  if (zoneId === 'aisles') {
    const aisle = aislesOf(store)[index] ?? aislesOf(store)[0];
    label = aisle.label;
    subtitle = aisle.categories.map((c) => c.name).join(' · ');
    skus = aisle.categories.flatMap((c) => c.skus.map((sku) => ({ sku, category: c.name })));
    availability = v('osa', 96.5) / 100;
    signOk = v('tagCompliance', 97) / 100;
    // Signals empty specific categories first.
    const hot = aisle.categories.some((c) => (active.includes('fluSurge') && (c.id === 'coldflu' || c.id === 'pain')) || (active.includes('hurricane') && (c.id === 'beverages' || c.id === 'firstaid' || c.id === 'electronics' || c.id === 'snacks')) || (active.includes('heat') && (c.id === 'beverages' || c.id === 'skin')));
    if (hot) availability -= 0.1;
  } else if (zoneId === 'endcaps') {
    rows = 3;
    const theme = catalog.endcaps[index % catalog.endcaps.length];
    label = `End cap ${index + 1}`;
    subtitle = theme;
    const cat = CATEGORIES[(index * 3 + 3) % CATEGORIES.length];
    skus = Array.from({ length: 12 }, (_, i) => ({ sku: cat.skus[i % cat.skus.length], category: cat.name }));
    availability = v('endOsa', 97) / 100;
    signOk = v('promoSign', 96.5) / 100;
    const hr = r();
    header = { text: theme, status: hr < stale / Math.max(2, sectionCount(store, 'endcaps')) + (1 - signOk) * 1.5 ? (r() < 0.6 ? 'expired' : 'missing') : 'ok' };
    if (active.includes('hurricane') && index === 0) availability -= 0.3;
    if (active.includes('fluSurge') && index === 1) availability -= 0.2;
  } else {
    rows = 3;
    label = `Seasonal bay ${index + 1}`;
    subtitle = 'Holiday set';
    skus = Array.from({ length: 12 }, (_, i) => ({ sku: catalog.seasonal[(i + index * 3) % catalog.seasonal.length], category: 'Seasonal' }));
    availability = v('seasOsa', 95.5) / 100;
    signOk = v('seasSign', 96) / 100;
    header = { text: 'Holiday gifts header', status: r() < (1 - signOk) * 2 ? 'missing' : 'ok' };
  }

  // The detail tab shows where the gaps are, so the bay's own rate is the zone rate concentrated by a stable per-bay weight.
  const weight = 0.5 + r() * 2.2;
  const pEmpty = clamp((1 - availability) * 2.4 * weight, 0, 0.6);
  const pSign = clamp((1 - signOk) * 2.4 * (0.5 + r() * 2.2), 0, 0.5);
  const resetDone = zoneId === 'seasonal' ? v('resetDone', 96) / 100 : 1;
  const oldSetBay = zoneId === 'seasonal' && r() < (1 - resetDone) * 2.5;

  const facings: Facing[] = [];
  for (let i = 0; i < rows * cols; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const item = skus[i % skus.length];
    const u = r();
    const u2 = r();
    const u3 = r();
    let status: FacingStatus = 'ok';
    let cause: GapCause | undefined;
    let onHand = 4 + Math.floor(r() * 14);
    let backroom = Math.floor(r() * 10);
    let sinceHr: number | undefined;
    if (oldSetBay && u < 0.7) status = 'old-set';
    else if (u < pEmpty) {
      status = 'empty';
      cause = u3 < 0.45 ? 'backroom' : u3 < 0.75 ? 'phantom' : 'supply';
      if (cause === 'backroom') {
        backroom = 6 + Math.floor(r() * 12);
        onHand = backroom;
      } else if (cause === 'phantom') {
        backroom = 0;
        onHand = 2 + Math.floor(r() * 5);
      } else {
        backroom = 0;
        onHand = 0;
      }
      sinceHr = Number((0.4 + r() * 9).toFixed(1));
    } else if (u < pEmpty * 1.45) status = 'low';
    else if (u < pEmpty * 1.6) status = 'misplaced';
    else if (u2 < pSign) status = u3 < 0.4 ? 'tag-missing' : u3 < 0.75 ? 'tag-wrong' : 'promo-expired';
    facings.push({ id: `${zoneId}-${index}-${row}${col}`, row, col, sku: item.sku, category: item.category, status, onHand, backroom, cause, sinceHr, price: price(r), sign: catalog.signTypes[zoneId === 'aisles' ? (u2 < 0.3 ? 1 : 0) : zoneId === 'endcaps' ? 2 : 5] });
  }
  const empty = facings.filter((f) => f.status === 'empty').length;
  const signIssues = facings.filter((f) => isSignIssue(f.status)).length + (header && header.status !== 'ok' ? 1 : 0);
  return { zoneId, index, label, subtitle, rows, cols, facings, availability: 1 - facings.filter((f) => f.status === 'empty' || f.status === 'old-set').length / facings.length, signCompliance: 1 - facings.filter((f) => isSignIssue(f.status)).length / facings.length, empty, signIssues, header };
}

export function shelfSections(store: StoreConfig, zoneId: string, snap: ZoneSnapshot | undefined, scenarios: string[]) {
  return Array.from({ length: sectionCount(store, zoneId) }, (_, i) => shelfSection(store, zoneId, i, snap, scenarios));
}

/* ---------- locked cases ---------- */

export interface LockedCase {
  index: number;
  id: string;
  name: string;
  where: string;
  /** Approaches per hour at this case. */
  approaches: number;
  /** Seconds a shopper stays at the case. */
  dwell: number;
  /** Seconds until a colleague arrives. */
  response: number;
  /** Share of approaches that get the case opened. */
  served: number;
  /** Share of approaches that end with the product in the basket. */
  basket: number;
  /** Estimated sales that walked today, dollars. */
  lost: number;
  /** A shopper is standing at the case right now, for this many seconds. */
  waitingNow: number | null;
}

export function lockedCases(store: StoreConfig, snap: ZoneSnapshot | undefined, tick = 0): LockedCase[] {
  const n = store.template.lockedCases;
  const v = (id: string, fb: number) => snap?.byId[id]?.value ?? fb;
  const aisles = aislesOf(store);
  const weights = Array.from({ length: n }, (_, i) => 0.55 + (noise1(`${store.id}:lk:w:${i}`) + 1) * 0.6);
  const wMean = weights.reduce((a, b) => a + b, 0) / n;
  const slow = Array.from({ length: n }, (_, i) => 0.7 + (noise1(`${store.id}:lk:s:${i}`) + 1) * 0.42);
  const sMean = slow.reduce((a, b) => a + b, 0) / n;
  const totalApproaches = v('lockedApproaches', 26);
  const lostTotal = v('lostSales', 90);
  const lostW = weights.map((w, i) => w * slow[i]);
  const lostSum = lostW.reduce((a, b) => a + b, 0);
  return Array.from({ length: n }, (_, i) => {
    const cat = catalog.locked[i % catalog.locked.length];
    const k = slow[i] / sMean;
    const response = Math.round(v('response', 62) * k);
    const served = clamp(v('unlockRate', 78) - (k - 1) * 30, 15, 99);
    const basket = clamp(v('basketRate', 61) - (k - 1) * 34, 8, 97);
    // A shopper is at the busiest, slowest cases more often; the wait counter runs with the live tick.
    const phase = smoothNoise(`${store.id}:lk:now:${i}`, tick / 5);
    const waiting = phase > 0.55 - k * 0.18 ? Math.round(12 + (phase + 1) * 0.5 * response * 1.2) : null;
    return { index: i, id: cat.id, name: cat.name, where: aisles.length ? aisles[(i * 2 + 1) % aisles.length].label : 'Front wall', approaches: Math.max(1, Math.round((totalApproaches * weights[i]) / wMean / n)), dwell: Math.round(v('lockedDwell', 48) * (0.8 + k * 0.25)), response, served, basket, lost: Math.round((lostTotal * lostW[i]) / lostSum), waitingNow: waiting };
  });
}

export interface LockedEvent {
  time: string;
  caseName: string;
  dwell: number;
  response: number | null;
  outcome: 'In basket' | 'Opened, not bought' | 'Walked away';
}

/** The last few interactions at the cases, newest first — what the case camera and the call button logged. */
export function lockedEvents(store: StoreConfig, cases: LockedCase[], hour: number, count = 7): LockedEvent[] {
  const out: LockedEvent[] = [];
  const bucket = Math.floor(hour * 6);
  for (let i = 0; i < count; i++) {
    const r = rng(`${store.id}:lk:ev:${bucket - i}`);
    const c = cases[Math.floor(r() * cases.length)];
    if (!c) break;
    const roll = r() * 100;
    const outcome: LockedEvent['outcome'] = roll < c.basket ? 'In basket' : roll < c.served ? 'Opened, not bought' : 'Walked away';
    const response = outcome === 'Walked away' ? null : Math.round(c.response * (0.5 + r()));
    const dwell = outcome === 'Walked away' ? Math.round(c.dwell * (0.9 + r() * 0.9)) : Math.round((response ?? 0) + 15 + r() * 40);
    out.push({ time: fmtHour(Math.max(OPEN_HOUR, hour - i * (0.06 + r() * 0.07) - 0.02)), caseName: c.name, dwell, response, outcome });
  }
  return out;
}

/** The approach → basket funnel, per 100 approaches. */
export function lockedFunnel(approaches: number, served: number, basket: number, dwellOk = 82) {
  return [
    { stage: 'Approached a case', value: approaches, share: 100 },
    { stage: 'Stayed to wait', value: (approaches * dwellOk) / 100, share: dwellOk },
    { stage: 'Case opened', value: (approaches * served) / 100, share: served },
    { stage: 'Placed in basket', value: (approaches * basket) / 100, share: basket },
  ];
}

/* ---------- queues & wait times ---------- */

export type ServicePointId = 'manned' | 'sco' | 'pickup' | 'dropoff' | 'drive' | 'photo' | 'clinic';

export interface ServicePoint {
  id: ServicePointId;
  zoneId: string;
  metricId: string;
  label: string;
  /** Minutes. */
  wait: number;
  /** Minutes: the promise the wait is held against. */
  target: number;
  alert: number;
  inLine: number;
  /** Positions open of positions available. */
  open: number;
  of: number;
}

const SP: { id: ServicePointId; zoneId: string; metricId: string; label: string }[] = [
  { id: 'manned', zoneId: 'checkout', metricId: 'mannedWait', label: 'Staffed checkout' },
  { id: 'sco', zoneId: 'checkout', metricId: 'scoWait', label: 'Self-checkout' },
  { id: 'pickup', zoneId: 'pharmacy', metricId: 'pickupWait', label: 'Pharmacy pick-up' },
  { id: 'dropoff', zoneId: 'pharmacy', metricId: 'dropoffWait', label: 'Pharmacy drop-off' },
  { id: 'drive', zoneId: 'pharmacy', metricId: 'driveWait', label: 'Drive-thru' },
  { id: 'photo', zoneId: 'services', metricId: 'photoWait', label: 'Photo' },
  { id: 'clinic', zoneId: 'services', metricId: 'clinicWait', label: 'MinuteClinic' },
];
export const SERVICE_POINTS = SP;

export function servicePoints(store: StoreConfig, snaps: Record<string, ZoneSnapshot>, zoneId?: string): ServicePoint[] {
  const t = store.template;
  const out: ServicePoint[] = [];
  for (const sp of SP) {
    if (zoneId && sp.zoneId !== zoneId) continue;
    const m = snaps[sp.zoneId]?.byId[sp.metricId];
    if (!m) continue;
    if (sp.id === 'sco' && t.selfCheckouts === 0) continue;
    const cfg = ZONES.find((z) => z.id === sp.zoneId)!.metrics.find((x) => x.id === sp.metricId)!;
    const of = sp.id === 'manned' ? t.registers : sp.id === 'sco' ? t.selfCheckouts : sp.id === 'pickup' ? Math.max(1, t.rxWindows - 1) : sp.id === 'photo' ? 2 : 1;
    const busy = clamp(m.value / (cfg.alert ?? 10), 0, 1);
    const open = sp.id === 'sco' ? Math.max(1, of - (noise1(`${store.id}:sco:down`) > 0.5 ? 1 : 0)) : Math.max(1, Math.min(of, Math.round(of * (0.5 + busy * 0.3))));
    const perMin = sp.id === 'sco' ? 1.5 : sp.id === 'manned' ? 1.1 : sp.id === 'clinic' ? 0.12 : 0.6;
    out.push({ id: sp.id, zoneId: sp.zoneId, metricId: sp.metricId, label: sp.label, wait: m.value, target: cfg.warn ?? 5, alert: cfg.alert ?? 10, inLine: Math.max(0, Math.round(m.value * perMin * open * 0.8)), open, of });
  }
  return out;
}

/** Today's wait at a service point, hour by hour, beside the same weekday's typical (mean of the last four). */
export function waitSeries(store: StoreConfig, sp: ServicePoint | { zoneId: string; metricId: string }, scenarios: string[]): { hour: number; label: string; today: number; typical: number }[] {
  const zone = ZONES.find((z) => z.id === sp.zoneId)!;
  const cfg = zone.metrics.find((m) => m.id === sp.metricId)!;
  const active = activeScenariosFor(store, scenarios);
  const out: { hour: number; label: string; today: number; typical: number }[] = [];
  for (let h = OPEN_HOUR; h <= CLOSE_HOUR; h++) {
    const today = metricValue(cfg, { store, hour: h, scenarios }, active);
    let typ = 0;
    for (const d of [-7, -14, -21, -28]) typ += metricValue(cfg, { store, hour: h, scenarios, dayOffset: d }, []);
    out.push({ hour: h, label: fmtHour(h).replace(':00', ''), today, typical: typ / 4 });
  }
  return out;
}

/* ---------- traffic ---------- */

export const HOURS = Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => OPEN_HOUR + i);
export const DOW_LABEL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOW_FACTOR = [0.84, 1.08, 0.98, 0.96, 1.0, 1.1, 1.04];

export interface TrafficGrid {
  /** [dow][hourIndex] entries per hour. */
  cells: number[][];
  max: number;
  peak: { dow: number; hour: number; value: number };
  /** Mean minutes in store by hour of day. */
  timeInStore: number[];
}

/** Entries by hour of day and day of week: a typical week (the last four weeks averaged). `scale` is entries/hr at the baseline. */
export function trafficGrid(seed: string, scale = 62, timeBase = 11.4, busyBias = 0): TrafficGrid {
  const cells: number[][] = [];
  let max = 0;
  let peak = { dow: 0, hour: OPEN_HOUR, value: 0 };
  for (let d = 0; d < 7; d++) {
    const row: number[] = [];
    for (const h of HOURS) {
      const weekend = d === 0 || d === 6;
      // Weekdays: commute bumps and an after-work peak. Weekends: one broad midday hump.
      const shape = weekend ? 0.55 + 0.9 * gaussianBump(h, 13, 3.2) : 0.42 + 0.22 * gaussianBump(h, 8.5, 1) + 0.45 * gaussianBump(h, 12.5, 1.6) + 0.74 * gaussianBump(h, 17.5, 2);
      const v = Math.max(0, Math.round(scale * (1 + busyBias * 0.3) * shape * 1.25 * DOW_FACTOR[d] * (1 + noise1(`${seed}:tr:${d}:${h}`) * 0.07)));
      row.push(v);
      if (v > max) {
        max = v;
        peak = { dow: d, hour: h, value: v };
      }
    }
    cells.push(row);
  }
  const timeInStore = HOURS.map((h) => Number((timeBase + 2.2 * gaussianBump(h, 17.5, 2) + 0.8 * gaussianBump(h, 12.5, 1.5) + noise1(`${seed}:tis:${h}`) * 0.4).toFixed(1)));
  return { cells, max, peak, timeInStore };
}

/** Today's entries and exits by hour up to now, from the entrance zone's curve. */
export function trafficToday(store: StoreConfig, hour: number, scenarios: string[]) {
  const zone = ZONES.find((z) => z.id === 'entrance')!;
  const cfg = zone.metrics.find((m) => m.id === 'entries')!;
  const active = activeScenariosFor(store, scenarios);
  return HOURS.map((h) => {
    const entries = metricValue(cfg, { store, hour: h + 0.5, scenarios }, active);
    const exits = Math.round(entries * (0.93 + noise1(`${store.id}:ex:${h}`) * 0.08));
    return { hour: h, label: fmtHour(h).replace(':00', ''), entries, exits, past: h < hour };
  });
}

/* ---------- store conditions ---------- */

export type ConditionType = 'spill' | 'trash' | 'disorganized' | 'blocked';
export const CONDITION_LABEL: Record<ConditionType, string> = { spill: 'Spill or wet floor', trash: 'Trash or debris', disorganized: 'Disorganized section', blocked: 'Blocked aisle' };

export interface ConditionAlert {
  id: string;
  type: ConditionType;
  /** Index into the layout's spot anchors. */
  spot: number;
  where: string;
  /** Minutes the alert has been open. */
  openMin: number;
  confidence: number;
  status: 'open' | 'assigned' | 'cleared';
  assignee?: string;
}

const SPOT_NAMES = ['Entrance mat', 'Front end, by self-checkout', 'Aisle 2, mid-run', 'Cooler end cap', 'Aisle 4, back', 'Seasonal aisle', 'Pharmacy waiting area', 'Aisle 6, front', 'Photo counter', 'Back wall'];
export const SPOT_COUNT = SPOT_NAMES.length;

export function conditionAlerts(store: StoreConfig, snap: ZoneSnapshot | undefined, hour: number, scenarios: string[]): ConditionAlert[] {
  const v = (id: string, fb: number) => Math.max(0, Math.round(snap?.byId[id]?.value ?? fb));
  const active = activeScenariosFor(store, scenarios).map((s) => s.id);
  const want: [ConditionType, number][] = [
    ['spill', v('spills', 0)],
    ['trash', v('trash', 1)],
    ['disorganized', v('disorganized', 1)],
  ];
  const out: ConditionAlert[] = [];
  const r = rng(`${store.id}:cond:${Math.floor(hour)}`);
  const used = new Set<number>();
  const pick = (prefer?: number) => {
    let s = prefer ?? Math.floor(r() * SPOT_COUNT);
    while (used.has(s)) s = (s + 1) % SPOT_COUNT;
    used.add(s);
    return s;
  };
  for (const [type, n] of want)
    for (let i = 0; i < Math.min(n, 3); i++) {
      const spot = type === 'spill' ? pick(active.includes('winterStorm') && i === 0 ? 0 : 3 + i) : type === 'trash' ? pick(i === 0 ? 1 : undefined) : pick(2 + i * 2);
      const openMin = Math.round(2 + r() * (snap?.byId.clearTime?.value ?? 8) * 2.2);
      const assigned = r() < 0.35;
      out.push({ id: `${type}-${spot}`, type, spot, where: SPOT_NAMES[spot], openMin, confidence: 0.84 + r() * 0.13, status: assigned ? 'assigned' : 'open', assignee: assigned ? 'Front-store colleague' : undefined });
    }
  // A couple already cleared today, so the tab shows the loop closing.
  for (let i = 0; i < 2; i++) {
    const type: ConditionType = i === 0 ? 'trash' : 'disorganized';
    const spot = pick();
    out.push({ id: `cleared-${i}`, type, spot, where: SPOT_NAMES[spot], openMin: Math.round(3 + r() * 9), confidence: 0.9, status: 'cleared', assignee: 'Front-store colleague' });
  }
  return out.sort((a, b) => (a.status === 'cleared' ? 1 : 0) - (b.status === 'cleared' ? 1 : 0) || b.openMin - a.openMin);
}

/* ---------- category engagement ---------- */

export interface CategoryRow {
  id: string;
  name: string;
  kind: 'category' | 'endcap' | 'seasonal';
  /** Shelf approaches per store per hour. */
  approaches: number;
  /** Seconds at shelf. */
  dwell: number;
  /** Share of approaches that put an item in the basket. */
  conversion: number;
  /** Change in conversion vs. the prior four weeks, points. */
  trend: number;
  /** Any of the category behind glass. */
  locked: boolean;
}

const LOCKED_CATS = new Set(['shave', 'cosmetics', 'allergy', 'baby', 'electronics', 'oral']);

/**
 * Approaches, dwell and approach-to-basket by category, plus end caps and the
 * seasonal set as their own rows. `seed` names the scope (a store id, a
 * district, a filter set) so each scope has its own stable texture; `conv`
 * and `approaches` anchor the rows to that scope's KPI.
 */
export function categoryEngagement(seed: string, scenarios: string[], conv = 42.5, approaches = 118, lockedPenalty = 0): CategoryRow[] {
  const flu = scenarios.includes('fluSurge');
  const storm = scenarios.includes('hurricane');
  const heat = scenarios.includes('heat');
  const fest = scenarios.includes('festival');
  const BASE: Record<string, [number, number, number]> = {
    // share of approaches, dwell seconds, conversion offset
    coldflu: [0.085, 38, 6], pain: [0.07, 30, 8], allergy: [0.05, 36, 3], vitamins: [0.075, 52, -4], digestive: [0.04, 34, 4], oral: [0.065, 28, 7], skin: [0.08, 58, -7], hair: [0.07, 49, -3],
    cosmetics: [0.075, 74, -11], shave: [0.055, 41, -6], baby: [0.035, 33, 5], household: [0.06, 22, 12], snacks: [0.095, 19, 14], beverages: [0.09, 14, 18], firstaid: [0.03, 31, 2], electronics: [0.025, 44, -9],
  };
  const rows: CategoryRow[] = CATEGORIES.map((c) => {
    const [share, dwell, off] = BASE[c.id] ?? [0.05, 35, 0];
    let a = approaches * share * (1 + noise1(`${seed}:ce:a:${c.id}`) * 0.12);
    let cv = conv + off + noise1(`${seed}:ce:c:${c.id}`) * 2.5;
    if (flu && (c.id === 'coldflu' || c.id === 'pain' || c.id === 'vitamins')) {
      a *= 1.45;
      cv += 4;
    }
    if (storm && (c.id === 'beverages' || c.id === 'firstaid' || c.id === 'electronics' || c.id === 'snacks')) {
      a *= 1.6;
      cv += 6;
    }
    if (heat && (c.id === 'beverages' || c.id === 'skin')) {
      a *= 1.35;
      cv += 3;
    }
    if (fest && (c.id === 'snacks' || c.id === 'beverages')) a *= 1.3;
    const locked = LOCKED_CATS.has(c.id);
    if (locked) cv -= 3 + lockedPenalty * 9;
    return { id: c.id, name: c.name, kind: 'category', approaches: Number(a.toFixed(1)), dwell: Math.round(dwell * (1 + noise1(`${seed}:ce:d:${c.id}`) * 0.08) + (locked ? 6 + lockedPenalty * 14 : 0)), conversion: Number(clamp(cv, 8, 80).toFixed(1)), trend: Number((noise1(`${seed}:ce:t:${c.id}`) * 2.4 - (locked ? lockedPenalty * 2 : 0)).toFixed(1)), locked };
  });
  rows.push({ id: 'endcaps', name: 'End caps', kind: 'endcap', approaches: Number((approaches * 0.2 * (fest ? 1.25 : 1)).toFixed(1)), dwell: 21, conversion: Number(clamp(conv - 8.5 + noise1(`${seed}:ce:c:end`) * 2, 8, 80).toFixed(1)), trend: Number((noise1(`${seed}:ce:t:end`) * 2).toFixed(1)), locked: false });
  rows.push({ id: 'seasonal', name: 'Seasonal set', kind: 'seasonal', approaches: Number((approaches * 0.125 * (fest ? 1.4 : heat ? 1.25 : 1)).toFixed(1)), dwell: 41, conversion: Number(clamp(conv - 11.5 + noise1(`${seed}:ce:c:sea`) * 2, 8, 80).toFixed(1)), trend: Number((noise1(`${seed}:ce:t:sea`) * 2 + 1).toFixed(1)), locked: false });
  return rows;
}

/* ---------- SKU-level lists for a scope ---------- */

export interface SkuGap {
  sku: string;
  category: string;
  /** Stores in the scope where the SKU is out right now. */
  stores: number;
  /** Mean hours out. */
  hours: number;
  cause: GapCause;
}

/** SKUs out in the most stores of a scope. `emptyShare` is 1 − availability for the scope; `n` its store count. */
export function topGaps(seed: string, scenarios: string[], n: number, emptyShare: number, limit = 8): SkuGap[] {
  const flu = scenarios.includes('fluSurge');
  const storm = scenarios.includes('hurricane');
  const heat = scenarios.includes('heat');
  const all: SkuGap[] = [];
  for (const c of CATEGORIES)
    for (const sku of c.skus) {
      let w = 0.4 + (noise1(`${seed}:gap:${sku}`) + 1) * 1.3;
      if (flu && (c.id === 'coldflu' || c.id === 'pain')) w *= 3.2;
      if (storm && (c.id === 'beverages' || c.id === 'electronics' || c.id === 'firstaid')) w *= 3.4;
      if (heat && (c.id === 'beverages' || c.id === 'skin')) w *= 2.4;
      const u = (noise1(`${seed}:gapc:${sku}`) + 1) / 2;
      const stores = Math.max(n > 1 ? 0 : 0, Math.round(n * emptyShare * w * (n === 1 ? 6 : 1)));
      all.push({ sku, category: c.name, stores: Math.min(n, stores), hours: Number((1.5 + ((noise1(`${seed}:gaph:${sku}`) + 1) / 2) * 11).toFixed(1)), cause: u < 0.4 ? 'backroom' : u < 0.7 ? 'phantom' : 'supply' });
    }
  return all.sort((a, b) => b.stores - a.stores || b.hours - a.hours).slice(0, limit);
}

export interface SignRow {
  type: string;
  /** Share of tags and signs of this type that are right. */
  compliance: number;
  /** SKUs or fixtures flagged in the scope. */
  exceptions: number;
}

export function signageByType(seed: string, overall: number, n: number): SignRow[] {
  const off = [0.6, -1.4, -2.6, 0.2, -1.8, -3.2];
  return catalog.signTypes.map((type, i) => {
    const compliance = clamp(overall + off[i] + noise1(`${seed}:sg:${i}`) * 0.9, 60, 100);
    const perStore = [1500, 220, 14, 60, 8, 4][i];
    return { type, compliance: Number(compliance.toFixed(1)), exceptions: Math.round(((100 - compliance) / 100) * perStore * n) };
  });
}

export interface SkuSignIssue {
  sku: string;
  category: string;
  issue: 'Tag shows old price' | 'Promo tag expired' | 'Tag missing' | 'Wrong promo tag';
  stores: number;
}

export function topSignIssues(seed: string, n: number, signGap: number, limit = 6): SkuSignIssue[] {
  const issues: SkuSignIssue['issue'][] = ['Tag shows old price', 'Promo tag expired', 'Tag missing', 'Wrong promo tag'];
  const all: SkuSignIssue[] = [];
  for (const c of CATEGORIES)
    for (const sku of c.skus) {
      const w = (noise1(`${seed}:si:${sku}`) + 1) * 1.6;
      all.push({ sku, category: c.name, issue: issues[hashString(`${seed}:${sku}`) % 4], stores: Math.min(n, Math.round(n * signGap * w * (n === 1 ? 8 : 1.4))) });
    }
  return all.sort((a, b) => b.stores - a.stores).slice(0, limit);
}

/** Which zone a store is being asked about most urgently, with its headline — for cards that point into the twin. */
export function hottestZone(store: StoreConfig, snaps: Record<string, ZoneSnapshot>) {
  let best = zonesFor(store)[0];
  for (const z of zonesFor(store)) if ((snaps[z.id]?.urgency ?? 0) > (snaps[best.id]?.urgency ?? 0)) best = z;
  return best;
}

export { dowOf };
