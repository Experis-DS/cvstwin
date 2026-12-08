import type { NarrateRequest } from '../../api/_narrate';
import type { StoreConfig, ZoneConfig } from '../config/types';
import { SCENARIOS, zonesFor, fillTemplate, fmtHour, type ZoneSnapshot } from '../data/metrics';
import { describeStore } from '../data/stores';

/**
 * Client for the store-intelligence proxy. Streams tokens, parses the
 * structured JSON, caches per (store, zone, scenario-set, clock-hour) and
 * never blocks the UI: if a call exceeds 6s or fails, the cached (or
 * template) narrative is served with a "cached" badge.
 */

export interface Narrative {
  narrative: string;
  confidence: number;
  signals: string[];
  actions: { id: string; label: string; impact: string; owner: string; via?: string }[];
  /** live = generated now; cached = served from cache; template = offline fallback. */
  source: 'live' | 'cached' | 'template';
  model?: string;
  streaming?: boolean;
}

const TIMEOUT_MS = 6000;
/** Proxy origin. Empty = same origin (Vite dev / Vercel). Set VITE_API_BASE on static hosts like GitHub Pages. */
const API = ((import.meta.env.VITE_API_BASE as string | undefined) ?? '').replace(/\/$/, '');
const LS_KEY = 'store-twin-narratives-v1';

const memory = new Map<string, Narrative>();
(function hydrate() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) for (const [k, v] of Object.entries(JSON.parse(raw) as Record<string, Narrative>)) memory.set(k, { ...v, source: 'cached' });
  } catch {
    /* storage unavailable */
  }
})();
function persist() {
  try {
    const obj: Record<string, Narrative> = {};
    let n = 0;
    for (const [k, v] of memory) {
      if (n++ > 400) break;
      obj[k] = { ...v, streaming: false };
    }
    localStorage.setItem(LS_KEY, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

export function cacheKey(kind: string, storeId: string, zoneId: string | null, scenarios: string[], hour: number, extra = '') {
  return [kind, storeId, zoneId ?? '-', [...scenarios].sort().join('+') || 'base', Math.floor(hour), extra].join('|');
}

export function getCached(key: string) {
  return memory.get(key);
}

/* ---- request builders ---- */

function metricsPayload(snap: ZoneSnapshot) {
  return snap.metrics.map((m) => ({ id: m.id, label: m.label, value: m.value, display: m.display, severity: Number(m.severity.toFixed(2)) }));
}

function scenarioLabels(ids: string[]) {
  return SCENARIOS.filter((s) => ids.includes(s.id)).map((s) => `${s.label} (${s.brief})`);
}

function storePayload(store: StoreConfig) {
  return { name: store.name, city: store.city, storyLine: store.storyLine, format: describeStore(store), district: store.district };
}

export function zoneRequest(kind: 'zone' | 'scenario', store: StoreConfig, zone: ZoneConfig, snap: ZoneSnapshot, hour: number, scenarios: string[]): NarrateRequest {
  return {
    kind,
    store: storePayload(store),
    hour: fmtHour(hour),
    scenarios: scenarioLabels(scenarios),
    zone: { id: zone.id, name: zone.name, signals: zone.signals, actions: zone.actions.map((a) => ({ ...a, impact: fillTemplate(a.impact, snap) })) },
    metrics: metricsPayload(snap),
  };
}

export function briefingRequest(store: StoreConfig, snaps: Record<string, ZoneSnapshot>, hour: number, scenarios: string[], question?: string): NarrateRequest {
  const zones = zonesFor(store);
  const ranked = [...zones].sort((a, b) => snaps[b.id].urgency - snaps[a.id].urgency);
  const top = ranked.slice(0, 3);
  const actions = top.flatMap((z) => z.actions.slice(0, 2).map((a) => ({ ...a, impact: fillTemplate(a.impact, snaps[z.id]) })));
  return {
    kind: question ? 'ask' : 'briefing',
    store: storePayload(store),
    hour: fmtHour(hour),
    scenarios: scenarioLabels(scenarios),
    zone: { id: 'store', name: store.name, signals: [...new Set(zones.flatMap((z) => z.signals))].slice(0, 8), actions },
    metrics: question ? ranked.flatMap((z) => metricsPayload(snaps[z.id]).filter((m) => m.severity > 0 || ['headline', 'support'].includes(snaps[z.id].byId[m.id].role ?? ''))) : [],
    zones: ranked.map((z) => {
      const s = snaps[z.id];
      const head = s.metrics.find((m) => m.role === 'headline') ?? s.metrics[0];
      return { id: z.id, name: z.name, urgency: Number(s.urgency.toFixed(2)), headline: `${head.label} ${head.display}`, metrics: s.metrics.slice(0, 6).map((m) => ({ id: m.id, label: m.label, display: m.display })) };
    }),
    question,
  };
}

/* ---- fallbacks ---- */

export function templateNarrative(zone: ZoneConfig, snap: ZoneSnapshot): Narrative {
  return {
    narrative: fillTemplate(zone.narrativeTemplate, snap),
    confidence: 0.6,
    signals: zone.signals.slice(0, 3),
    actions: zone.actions.slice(0, 3).map((a) => ({ ...a, impact: fillTemplate(a.impact, snap) })),
    source: 'template',
  };
}

export function templateBriefing(store: StoreConfig, snaps: Record<string, ZoneSnapshot>): Narrative {
  const ranked = [...zonesFor(store)].sort((a, b) => snaps[b.id].urgency - snaps[a.id].urgency).slice(0, 3);
  const parts = ranked.map((z) => fillTemplate(z.narrativeTemplate, snaps[z.id]).split('. ')[0] + '.');
  return {
    narrative: `${store.name}: ${parts.join(' ')}`,
    confidence: 0.6,
    signals: [...new Set(ranked.flatMap((z) => z.signals))].slice(0, 4),
    actions: ranked.flatMap((z) => z.actions.slice(0, 1).map((a) => ({ ...a, impact: fillTemplate(a.impact, snaps[z.id]) }))),
    source: 'template',
  };
}

/* ---- streaming call ---- */

const NARR_RE = /"narrative"\s*:\s*"((?:[^"\\]|\\.)*)/;

function unescapeJson(s: string) {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s.replace(/\\n/g, ' ').replace(/\\"/g, '"');
  }
}

export interface StreamHandle {
  promise: Promise<Narrative>;
  abort: () => void;
}

const inflight = new Map<string, StreamHandle>();

/**
 * Generate (or reuse) a narrative. `onPartial` receives streaming text.
 * Resolves with the final narrative; falls back after TIMEOUT_MS or error.
 */
export function narrate(key: string, req: NarrateRequest, fallback: Narrative, onPartial?: (n: Narrative) => void, force = false): StreamHandle {
  const cached = memory.get(key);
  if (cached && !force) {
    const n = { ...cached, source: cached.source === 'live' ? 'cached' : cached.source, streaming: false } as Narrative;
    return { promise: Promise.resolve(n), abort: () => {} };
  }
  const existing = inflight.get(key);
  if (existing && !force) return existing;

  const ctrl = new AbortController();
  let settled = false;
  let partialText = '';
  const partial: Narrative = { ...fallback, narrative: '', source: 'live', streaming: true, model: 'claude-sonnet-4-6' };

  const promise = new Promise<Narrative>((resolve) => {
    const finish = (n: Narrative) => {
      if (settled) return;
      settled = true;
      inflight.delete(key);
      resolve(n);
    };
    const timer = setTimeout(() => {
      // Serve what we have: cache, else template. Keep the stream going in the background.
      if (settled) return;
      const c = memory.get(key);
      finish(c ? { ...c, source: 'cached', streaming: false } : { ...fallback, streaming: false });
    }, TIMEOUT_MS);

    (async () => {
      try {
        if (!(await proxyAvailable())) throw new Error('no proxy');
        const res = await fetch(`${API}/api/narrate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(`proxy ${res.status}`);
        const model = res.headers.get('x-model') ?? undefined;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          partialText += dec.decode(value, { stream: true });
          const m = partialText.match(NARR_RE);
          if (m && onPartial) {
            partial.narrative = unescapeJson(m[1]);
            partial.model = model;
            onPartial({ ...partial });
          }
        }
        clearTimeout(timer);
        const json = safeParse(partialText);
        const result: Narrative = json
          ? {
              narrative: String(json.narrative ?? ''),
              confidence: Number(json.confidence ?? 0.7),
              signals: Array.isArray(json.signals) ? json.signals.slice(0, 4).map(String) : fallback.signals,
              actions: Array.isArray(json.actions) && json.actions.length ? json.actions.slice(0, 3) : fallback.actions,
              source: 'live',
              model,
              streaming: false,
            }
          : { ...fallback, streaming: false };
        if (json) {
          memory.set(key, { ...result, source: 'live' });
          persist();
        }
        if (settled && json) onPartial?.({ ...result, source: 'live' });
        finish(result);
      } catch {
        clearTimeout(timer);
        const c = memory.get(key);
        finish(c ? { ...c, source: 'cached', streaming: false } : { ...fallback, streaming: false });
      }
    })();
  });

  const handle = { promise, abort: () => ctrl.abort() };
  inflight.set(key, handle);
  return handle;
}

function safeParse(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Is the proxy configured? Cached after first check. */
let proxyProbe: Promise<boolean> | null = null;
export function proxyAvailable(): Promise<boolean> {
  // One probe per page load, shared by every caller.
  proxyProbe ??= fetch(`${API}/api/narrate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'zone' }) })
    // The function answers a probe with 400 (bad request) when it is there and has a key. A static host answers 404/405.
    .then((r) => r.status === 400 || r.status === 200)
    .catch(() => false);
  return proxyProbe;
}

/* ---- Insights agent: question → chart spec ---- */

export interface VizAnswer {
  spec: unknown;
  narrative: string;
  followups: string[];
  model?: string;
}

/**
 * Ask the model for a chart spec. Resolves null on timeout / error / no
 * proxy so the caller can fall back to the local parser. Not cached: the
 * question is usually one-off and the spec renders instantly anyway.
 */
export async function fetchViz(question: string, schema: unknown, context: unknown, scenarios: string[], timeoutMs = 9000): Promise<VizAnswer | null> {
  if (!(await proxyAvailable())) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const req: NarrateRequest = { kind: 'viz', store: { name: 'estate', city: '', storyLine: '' }, hour: '', scenarios, metrics: [], question, schema, context };
    const res = await fetch(`${API}/api/narrate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), signal: ctrl.signal });
    if (!res.ok) return null;
    const text = await res.text();
    const json = safeParse(text);
    if (!json || typeof json.spec !== 'object') return null;
    return { spec: json.spec, narrative: String(json.narrative ?? ''), followups: Array.isArray(json.followups) ? json.followups.slice(0, 2).map(String) : [], model: res.headers.get('x-model') ?? undefined };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
