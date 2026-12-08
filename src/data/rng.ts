/** Deterministic, seedable PRNG utilities. Everything synthetic derives from these. */

export function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32 */
export function rng(seed: number | string) {
  let a = (typeof seed === 'string' ? hashString(seed) : seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform in [-1, 1] from a key — stable across renders. */
export function noise1(key: string): number {
  // FNV alone barely moves the high bits when only the last character changes
  // (day 4 vs. day 5), so finish with an avalanche step.
  let h = hashString(key);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h / 4294967296) * 2 - 1;
}

/** Smooth 1D value noise in [-1, 1] over t with integer lattice. */
export function smoothNoise(key: string, t: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const a = noise1(`${key}:${i}`);
  const b = noise1(`${key}:${i + 1}`);
  const u = f * f * (3 - 2 * f);
  return a * (1 - u) + b * u;
}

export function gaussianBump(x: number, center: number, width: number) {
  const d = (x - center) / width;
  return Math.exp(-0.5 * d * d);
}

export const clamp = (v: number, lo = -Infinity, hi = Infinity) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
