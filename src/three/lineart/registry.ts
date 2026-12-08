import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { makeHairline, makeSilhouette, updateResolution, type HairlineOptions } from './materials';
import { STYLE } from '../../style/tokens';

/**
 * One material per (group, style). Groups are usually zone ids so a
 * whole zone can be de-emphasized (40% weight) in one call.
 */
type Level = 'structure' | 'emphasis';

const hairlines = new Map<string, LineMaterial>();
const silhouettes = new Map<string, THREE.ShaderMaterial>();
const groupWeights = new Map<string, number>();
let projector = false;
let wobble = STYLE.wobblePx;

const levelColor = (l: Level) => (l === 'structure' ? STYLE.lineStructure : STYLE.lineEmphasis);
const baseWidth = () => (projector ? STYLE.lineWidthProjector : STYLE.lineWidth);

export function hairline(group: string, level: Level = 'structure', extra: Partial<HairlineOptions> = {}) {
  const key = `${group}|${level}|${extra.dashed ? 'd' : 's'}|${extra.color ?? ''}`;
  let m = hairlines.get(key);
  if (!m) {
    m = makeHairline({ color: extra.color ?? levelColor(level), width: baseWidth(), wobble, ...extra });
    m.userData.group = group;
    m.userData.level = level;
    hairlines.set(key, m);
    applyWeight(m, groupWeights.get(group) ?? 1);
  }
  return m;
}

export function silhouette(group: string, level: Level = 'emphasis') {
  const key = `${group}|${level}`;
  let m = silhouettes.get(key);
  if (!m) {
    m = makeSilhouette(levelColor(level), baseWidth());
    m.userData.group = group;
    silhouettes.set(key, m);
    applySilWeight(m, groupWeights.get(group) ?? 1);
  }
  return m;
}

function applyWeight(m: LineMaterial, w: number) {
  m.linewidth = baseWidth() * Math.max(w, 0.6);
  m.opacity = (m.userData.baseOpacity ?? 1) * w;
}
function applySilWeight(m: THREE.ShaderMaterial, w: number) {
  m.uniforms.uWidth.value = baseWidth() * Math.max(w, 0.6);
  m.uniforms.uOpacity.value = w;
}

/** Set relative weight (0..1) for a group; `null` group resets all. */
export function setGroupWeight(group: string | null, w: number) {
  if (group === null) {
    groupWeights.clear();
    for (const m of hairlines.values()) applyWeight(m, w);
    for (const m of silhouettes.values()) applySilWeight(m, w);
    return;
  }
  groupWeights.set(group, w);
  for (const m of hairlines.values()) if (m.userData.group === group) applyWeight(m, w);
  for (const m of silhouettes.values()) if (m.userData.group === group) applySilWeight(m, w);
}

/** Focus one group: it stays at 1, everything else drops to unfocusedWeight. */
export function focusGroup(group: string | null) {
  const groups = new Set<string>();
  for (const m of hairlines.values()) groups.add(m.userData.group);
  for (const m of silhouettes.values()) groups.add(m.userData.group);
  for (const g of groups) {
    const w = group === null || g === group || g === 'shell' && false ? 1 : STYLE.unfocusedWeight;
    setGroupWeight(g, w);
  }
}

export function setProjector(on: boolean) {
  projector = on;
  for (const [g, w] of groupWeights) setGroupWeight(g, w);
  for (const m of hairlines.values()) applyWeight(m, groupWeights.get(m.userData.group) ?? 1);
  for (const m of silhouettes.values()) applySilWeight(m, groupWeights.get(m.userData.group) ?? 1);
}

export function setWobble(px: number) {
  wobble = px;
  for (const m of hairlines.values()) {
    const sh = m.userData.shader;
    if (sh) sh.uniforms.uWobble.value = px;
  }
}

export function resize(w: number, h: number) {
  updateResolution(hairlines.values(), w, h);
  updateResolution(silhouettes.values(), w, h);
}

export function allLineMaterials() {
  return [...hairlines.values()];
}
