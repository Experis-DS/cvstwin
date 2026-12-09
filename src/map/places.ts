import conus from '../data/conus.json';
import { MARKETS, type MarketInfo } from '../data/stores';
import { projectXZ } from './projection';

/**
 * Places on the map, in km: states (polygons, for hit-testing and fit),
 * metros (the store-populated cities) and the regions they roll up to.
 * This is what the click ladder and the magnetic snap navigate between:
 * national › region › state › city › store.
 */

export interface Bbox {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface StatePlace {
  id: string;
  name: string;
  rings: [number, number][][];
  bbox: Bbox;
  cx: number;
  cz: number;
}

export interface MetroPlace {
  market: MarketInfo;
  name: string;
  region: string;
  state: string | null;
  count: number;
  x: number;
  z: number;
}

const raw = conus as unknown as { states: { id: string; name: string; rings: [number, number][][] }[] };

export const STATES: StatePlace[] = raw.states.map((s) => {
  const rings = s.rings.map((r) => r.map(([lng, lat]) => projectXZ(lng, lat)));
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const r of rings) for (const [x, z] of r) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { id: s.id, name: s.name, rings, bbox: { minX, minZ, maxX, maxZ }, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
});

function inRing(x: number, z: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** State under a km point, or null (ocean, Canada, Mexico). */
export function stateAt(x: number, z: number): StatePlace | null {
  for (const s of STATES) {
    if (x < s.bbox.minX || x > s.bbox.maxX || z < s.bbox.minZ || z > s.bbox.maxZ) continue;
    if (s.rings.some((r) => inRing(x, z, r))) return s;
  }
  return null;
}

export function nearestState(x: number, z: number): StatePlace {
  let best = STATES[0];
  let bd = Infinity;
  for (const s of STATES) {
    const d = (s.cx - x) ** 2 + (s.cz - z) ** 2;
    if (d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

export const METROS: MetroPlace[] = MARKETS.map((m) => {
  const [x, z] = projectXZ(m.lng, m.lat);
  return { market: m, name: m.name, region: m.region, state: stateAt(x, z)?.name ?? null, count: m.count, x, z };
});

/** A state's region: the region of most of its stores, else its nearest metro's. */
const STATE_REGION = new Map<string, string>();
for (const s of STATES) {
  const tally = new Map<string, number>();
  for (const m of METROS) if (m.state === s.name) tally.set(m.region, (tally.get(m.region) ?? 0) + m.count);
  let region: string | undefined;
  let best = -1;
  for (const [r, n] of tally) if (n > best) {
    best = n;
    region = r;
  }
  if (!region) region = nearestMetro(s.cx, s.cz).region;
  STATE_REGION.set(s.name, region);
}
export const regionOfState = (name: string) => STATE_REGION.get(name) ?? METROS[0].region;

export const REGION_BBOX: Record<string, Bbox> = {};
for (const s of STATES) {
  const r = regionOfState(s.name);
  const b = REGION_BBOX[r];
  REGION_BBOX[r] = b ? { minX: Math.min(b.minX, s.bbox.minX), minZ: Math.min(b.minZ, s.bbox.minZ), maxX: Math.max(b.maxX, s.bbox.maxX), maxZ: Math.max(b.maxZ, s.bbox.maxZ) } : { ...s.bbox };
}

export function nearestMetro(x: number, z: number, filter?: (m: MetroPlace) => boolean): MetroPlace {
  let best = METROS[0];
  let bd = Infinity;
  for (const m of METROS) {
    if (filter && !filter(m)) continue;
    // Larger metros pull a little harder — the field is where the stores are.
    const d = ((m.x - x) ** 2 + (m.z - z) ** 2) / (1 + Math.log10(1 + m.count) * 0.35);
    if (d < bd) {
      bd = d;
      best = m;
    }
  }
  return best;
}

/** The metro a drag was heading for: ahead of the centre, roughly along the drag, larger preferred. */
export function metroInDirection(cx: number, cz: number, dx: number, dz: number, exclude?: string): MetroPlace | null {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return null;
  const ux = dx / len;
  const uz = dz / len;
  let best: MetroPlace | null = null;
  let bs = Infinity;
  for (const m of METROS) {
    if (m.name === exclude) continue;
    const vx = m.x - cx;
    const vz = m.z - cz;
    const along = vx * ux + vz * uz;
    if (along <= 0) continue;
    const lateral = Math.abs(vx * uz - vz * ux);
    if (lateral > along * 0.9) continue; // outside a ~42° cone
    const score = (along + lateral * 1.4) / (1 + Math.log10(1 + m.count) * 0.3);
    if (score < bs) {
      bs = score;
      best = m;
    }
  }
  return best;
}

/** Visible km at zoom 1 (camera at 4700 m over a 34° lens; the nation with a margin). */
const VIEW_H_KM = 3000;

/** Zoom that fits a bbox with a margin, for the current viewport aspect. */
export function zoomToFit(b: Bbox, aspect = 16 / 9, margin = 0.82, max = 26) {
  const w = Math.max(60, b.maxX - b.minX);
  const h = Math.max(40, b.maxZ - b.minZ);
  return Math.min(max, Math.max(1, Math.min((VIEW_H_KM * margin) / h, (VIEW_H_KM * aspect * margin) / w)));
}

export const bboxCentre = (b: Bbox) => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });

/** The lower 48 as one box, and the zoom that fits a box into a frame of the given aspect (may be below 1). */
export const CONUS_BBOX: Bbox = Object.values(REGION_BBOX).reduce((a, b) => ({ minX: Math.min(a.minX, b.minX), minZ: Math.min(a.minZ, b.minZ), maxX: Math.max(a.maxX, b.maxX), maxZ: Math.max(a.maxZ, b.maxZ) }));
export function fitZoom(b: Bbox, aspect: number, margin = 0.86) {
  return Math.min((VIEW_H_KM * margin) / Math.max(40, b.maxZ - b.minZ), (VIEW_H_KM * aspect * margin) / Math.max(60, b.maxX - b.minX));
}

/** Ladder levels by zoom. */
export type MapLevel = 0 | 1 | 2 | 3;
export const LEVEL_NAME: Record<MapLevel, string> = { 0: 'National', 1: 'Region', 2: 'State', 3: 'City' };
export function levelFor(zoom: number): MapLevel {
  return zoom < 1.35 ? 0 : zoom < 4 ? 1 : zoom < 12 ? 2 : 3;
}
