import * as THREE from 'three';
import type { StoreConfig, StoreTemplateParams } from '../config/types';
import { rng } from '../data/rng';
import { SPOT_COUNT } from '../data/domain';

/**
 * Parametric pharmacy-store template. One function turns a store's
 * parameters into a placed-prop plan, named beacon anchors and the dolly
 * path. No per-store geometry is hand-built: an urban two-level store, a
 * suburban drive-thru store and a pharmacy inside a Target differ only by
 * their parameters and service switches.
 *
 * Axes: x across the store (left → right as seen from the front),
 * z depth (+z toward the front / lot, −z toward the pharmacy), y up. Metres.
 */

export type PropKind =
  | 'gondola'
  | 'endCap'
  | 'lockedCase'
  | 'register'
  | 'selfCheckout'
  | 'rxCounter'
  | 'rxShelving'
  | 'cooler'
  | 'photoKiosk'
  | 'serviceCounter'
  | 'waitingChairs'
  | 'seasonalBay'
  | 'basketStack'
  | 'cart'
  | 'wetFloorSign'
  | 'escalator'
  | 'canopy'
  | 'planter'
  | 'bench'
  | 'deskSmall'
  | 'figure'
  | 'tree'
  | 'car'
  | 'rtu'
  | 'pallet'
  | 'bollard'
  | 'column';

export interface PlacedProp {
  kind: PropKind;
  position: [number, number, number];
  rotationY?: number;
  /** Material group for focus dimming — a zone id or 'shell'. */
  group: string;
  args?: Record<string, number | boolean>;
  id?: string;
}

export interface Slab {
  size: [number, number, number];
  position: [number, number, number];
  group: string;
  /** Thin wall panels use fill; pure guide outlines don't. */
  fill?: boolean;
}

export interface DollyStop {
  id: string;
  label: string;
  camera: THREE.Vector3;
  target: THREE.Vector3;
}

export interface ZoneFrame {
  camera: THREE.Vector3;
  target: THREE.Vector3;
}

export interface StoreLayout {
  W: number;
  D: number;
  roofY: number;
  props: PlacedProp[];
  slabs: Slab[];
  anchors: Record<string, THREE.Vector3>;
  /** Lines figures drift along (browsing paths). */
  walkLines: { from: THREE.Vector3; to: THREE.Vector3; group: string }[];
  stops: DollyStop[];
  zoneFrames: Record<string, ZoneFrame>;
  /** Gondola run centres, for cameras and slot mapping. */
  runs: { x: number; z0: number; z1: number }[];
}

const FOOTPRINT = { S: [24, 18], M: [34, 24], L: [44, 30] } as const;

export function buildLayout(store: StoreConfig): StoreLayout {
  const t: StoreTemplateParams = store.template;
  const f = store.features;
  const [W, D] = FOOTPRINT[t.footprint];
  const roofY = 4.2;
  const r = rng(`${store.id}:layout`);
  const props: PlacedProp[] = [];
  const slabs: Slab[] = [];
  const anchors: Record<string, THREE.Vector3> = {};
  const walkLines: StoreLayout['walkLines'] = [];
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const front = D / 2;
  const back = -D / 2;
  const left = -W / 2;
  const right = W / 2;
  const oos = store.story.oos ?? 0;
  const busy = (store.story.trafficHigh ?? 0) + (store.story.understaffed ?? 0) * 0.6;

  /* ---- shell ---- */
  slabs.push({ size: [W + 1, 0.4, D + 1], position: [0, -0.4, 0], group: 'shell' });
  slabs.push({ size: [W + 1, 0.3, D + 1], position: [0, roofY, 0], group: 'shell', fill: false }); // roof as outline: open section
  slabs.push({ size: [W + 1, roofY, 0.25], position: [0, 0, back - 0.6], group: 'shell' }); // back wall
  const sideDepth = D * 0.6;
  slabs.push({ size: [0.25, roofY, sideDepth], position: [left - 0.6, 0, back + sideDepth / 2], group: 'shell' });
  slabs.push({ size: [0.25, roofY, sideDepth], position: [right + 0.6, 0, back + sideDepth / 2], group: 'shell' });
  for (let x = left + 9; x < right - 4; x += 10) props.push({ kind: 'column', position: [x, 0, back + D * 0.5], group: 'shell', args: { h: roofY } });

  /* ---- front: storefront and lot, or the host store's floor ---- */
  const entX = f.inTarget ? 0 : left + W * 0.24;
  const entW = 3.6;
  const lotDepth = 14;
  slabs.push({ size: [W + 16, 0.25, lotDepth], position: [0, -0.5, front + lotDepth / 2 + 1], group: 'lot', fill: true });
  if (f.inTarget) {
    // No storefront: the pharmacy opens onto the host store's sales floor.
    for (let i = 0; i < 4; i++) props.push({ kind: 'gondola', position: [left - 2 + i * ((W + 4) / 3), 0, front + 8.5], group: 'lot', args: { len: 6, seed: 40 + i, gaps: 0.05 } });
    for (let i = 0; i < 5; i++) props.push({ kind: 'figure', position: [left - 3 + r() * (W + 6), 0, front + 2.5 + r() * 4], rotationY: r() * Math.PI * 2, group: 'lot', args: { seed: i } });
    props.push({ kind: 'cart', position: [left + 3, 0, front + 4.5], rotationY: 0.6, group: 'lot' });
    slabs.push({ size: [W + 1, 0.5, 0.12], position: [0, roofY - 0.5, front + 0.5], group: 'entrance', fill: false }); // soffit that carries the pharmacy sign
    walkLines.push({ from: V(left - 5, 0, front + 5), to: V(right + 5, 0, front + 5), group: 'lot' });
  } else {
    const sillH = 0.5;
    const lw = entX - entW / 2 - left; // wall left of the doors
    const rw = right - (entX + entW / 2);
    slabs.push({ size: [lw, sillH, 0.2], position: [left + lw / 2, 0, front + 0.5], group: 'entrance' });
    slabs.push({ size: [rw, sillH, 0.2], position: [right - rw / 2, 0, front + 0.5], group: 'entrance' });
    slabs.push({ size: [W + 1, 0.6, 0.15], position: [0, roofY - 0.6, front + 0.5], group: 'entrance', fill: false }); // sign band
    for (let x = entX + entW / 2 + 2.2; x < right - 1; x += 4.2) slabs.push({ size: [2.6, 2.4, 0.06], position: [x, sillH + 0.1, front + 0.5], group: 'entrance', fill: false }); // window bays
    slabs.push({ size: [0.08, 2.5, 0.08], position: [entX - entW / 2, 0, front + 0.5], group: 'entrance' }); // door posts
    slabs.push({ size: [0.08, 2.5, 0.08], position: [entX + entW / 2, 0, front + 0.5], group: 'entrance' });
    slabs.push({ size: [entW, 0.08, 0.08], position: [entX, 2.5, front + 0.5], group: 'entrance' });
    for (let i = 0; i < 2; i++) props.push({ kind: 'bollard', position: [entX - 2.2 + i * 4.4, 0, front + 2.4], group: 'entrance' });
    for (let x = left - 5; x < right + 4; x += 3.4) if (r() < 0.5 + busy * 0.15) props.push({ kind: 'car', position: [x, 0, front + 11], rotationY: (r() - 0.5) * 0.06, group: 'lot' });
    props.push({ kind: 'planter', position: [entX - 4.4, 0, front + 3.2], group: 'lot' });
    props.push({ kind: 'planter', position: [right - 2, 0, front + 3.2], group: 'lot' });
    props.push({ kind: 'tree', position: [left - 6, 0, front + 5], group: 'lot', args: { seed: 0 } });
    if (store.area !== 'Urban') props.push({ kind: 'tree', position: [right + 6.5, 0, front + 12.5], group: 'lot', args: { seed: 1 } });
    props.push({ kind: 'cart', position: [entX + 3.4, 0, front + 3.0], rotationY: 0.3, group: 'lot' });
    props.push({ kind: 'cart', position: [entX + 4.2, 0, front + 3.3], rotationY: 0.35, group: 'lot' });
    walkLines.push({ from: V(left - 3, 0, front + 3.6), to: V(right + 3, 0, front + 3.6), group: 'lot' });
  }
  props.push({ kind: 'basketStack', position: [entX + 2.4, 0, front - 1.2], group: 'entrance' });
  props.push({ kind: 'figure', position: [entX + 0.4, 0, front - 0.6], rotationY: Math.PI, group: 'entrance', args: { seed: 2 } });
  anchors['entrance.center'] = V(entX, 3.5, front - 0.4);
  walkLines.push({ from: V(entX, 0, front + 2.5), to: V(entX, 0, front - 5), group: 'entrance' });

  /* ---- front end: staffed registers, then self-checkout ---- */
  const frontZ = front - 3.4;
  let cursor = entX + 4.6;
  const hasFront = !f.inTarget;
  if (hasFront) {
    for (let i = 0; i < t.registers; i++) {
      props.push({ kind: 'register', position: [cursor, 0, frontZ], rotationY: Math.PI, group: 'checkout', id: `register-${i + 1}` });
      anchors[`checkout.lane[${i}]`] = V(cursor, 2.0, frontZ);
      // The line runs back into the store from the register.
      const inLine = Math.min(4, 1 + Math.round(busy * 2 + (i === 0 ? 1 : 0)));
      for (let q = 0; q < inLine; q++) props.push({ kind: 'figure', position: [cursor - 0.2 + (q % 2) * 0.25, 0, frontZ - 1.2 - q * 0.9], rotationY: 0, group: 'checkout', args: { seed: q + i } });
      props.push({ kind: 'figure', position: [cursor + 0.2, 0, frontZ + 0.9], rotationY: Math.PI, group: 'checkout', args: { seed: 1 } }); // colleague
      cursor += 2.7;
    }
    cursor += 0.6;
    const cols = Math.ceil(t.selfCheckouts / 2);
    for (let i = 0; i < t.selfCheckouts; i++) {
      const c = i % cols;
      const row = Math.floor(i / cols);
      const x = cursor + c * 1.7;
      const z = frontZ + 0.5 - row * 2.6;
      props.push({ kind: 'selfCheckout', position: [x, 0, z], rotationY: row === 0 ? Math.PI : 0, group: 'checkout', id: `sco-${i + 1}` });
      anchors[`sco.kiosk[${i}]`] = V(x, 1.9, z);
      if ((i + (busy > 0.6 ? 0 : 1)) % 2 === 0) props.push({ kind: 'figure', position: [x + 0.1, 0, z + (row === 0 ? -0.8 : 0.8)], rotationY: row === 0 ? 0 : Math.PI, group: 'checkout', args: { seed: i } });
    }
    const coEnd = cursor + Math.max(0, cols - 1) * 1.7;
    anchors['checkout.center'] = V((entX + 4.6 + coEnd) / 2, 3.2, frontZ - 0.6);
    cursor = coEnd + 2;
  }

  /* ---- seasonal bays: front right, facing the entrance run ---- */
  const seasonN = t.footprint === 'S' ? 2 : 4;
  const seasZ = front - 4.0;
  if (hasFront) {
    for (let i = 0; i < seasonN; i++) {
      const x = right - 2.6 - i * 2.4;
      props.push({ kind: 'seasonalBay', position: [x, 0, seasZ], rotationY: Math.PI, group: 'seasonal', args: { seed: i + (store.story.resetLag ? 1 : 0) }, id: `seasonal-${i + 1}` });
      anchors[`seasonal.bay[${i}]`] = V(x, 2.7, seasZ);
    }
    anchors['seasonal.center'] = V(right - 2.6 - ((seasonN - 1) * 2.4) / 2, 3.3, seasZ - 0.4);
    props.push({ kind: 'figure', position: [right - 4, 0, seasZ - 1.6], rotationY: 0.2, group: 'seasonal', args: { seed: 0 } });
  }

  /* ---- gondola runs ---- */
  const frontZone = f.inTarget ? 3.5 : t.footprint === 'S' ? 6.6 : t.footprint === 'M' ? 8.2 : 9.2;
  const backZone = t.footprint === 'S' ? 6.4 : t.footprint === 'M' ? 7.4 : 8.2;
  const zFront = front - frontZone - 0.9;
  const zBack = back + backZone + 0.9;
  const n = t.aisles;
  const usableW = W - (f.inTarget ? 8 : 11);
  const pitch = Math.min(3.3, usableW / n);
  const x0 = -((n - 1) * pitch) / 2 + (f.inTarget ? 0 : 0.6);
  const runs: StoreLayout['runs'] = [];
  const drive = store.layout === 'Drive aisle' && zFront - zBack > 8;
  const midZ = (zFront + zBack) / 2;
  const gapsBase = 0.05 + oos * 0.22;
  let capIndex = 0;
  const cap = (x: number, z: number, rot: number) => {
    if (capIndex >= t.endCaps) return;
    props.push({ kind: 'endCap', position: [x, 0, z], rotationY: rot, group: 'endcaps', args: { seed: capIndex, gaps: 0.04 + oos * 0.2 }, id: `endcap-${capIndex + 1}` });
    anchors[`endcap[${capIndex}]`] = V(x, 2.45, z);
    capIndex++;
  };
  for (let i = 0; i < n; i++) {
    const x = x0 + i * pitch;
    runs.push({ x, z0: zBack, z1: zFront });
    if (drive) {
      const half = (zFront - zBack - 3.2) / 2;
      props.push({ kind: 'gondola', position: [x, 0, zFront - half / 2], rotationY: Math.PI / 2, group: 'aisles', args: { len: Number(half.toFixed(1)), seed: i * 2, gaps: gapsBase }, id: `run-${i + 1}a` });
      props.push({ kind: 'gondola', position: [x, 0, zBack + half / 2], rotationY: Math.PI / 2, group: 'aisles', args: { len: Number(half.toFixed(1)), seed: i * 2 + 1, gaps: gapsBase }, id: `run-${i + 1}b` });
    } else props.push({ kind: 'gondola', position: [x, 0, midZ], rotationY: Math.PI / 2, group: 'aisles', args: { len: Number((zFront - zBack).toFixed(1)), seed: i, gaps: gapsBase }, id: `run-${i + 1}` });
    anchors[`aisle[${i}]`] = V(x, 2.5, midZ + (drive ? (zFront - zBack) / 4 + 0.8 : 0));
  }
  // End caps: front ends first (the ones every shopper passes), then the drive aisle, then the back.
  for (let i = 0; i < n; i++) cap(x0 + i * pitch, zFront + 0.5, 0);
  if (drive) for (let i = 0; i < n; i++) cap(x0 + i * pitch, midZ + 1.1, Math.PI);
  for (let i = 0; i < n; i++) cap(x0 + i * pitch, zBack - 0.5, Math.PI);
  const xMid = x0 + ((n - 1) * pitch) / 2;
  anchors['aisle.center'] = V(xMid, 3.3, midZ);
  anchors['endcap.center'] = V(x0 + Math.floor((n - 1) / 2) * pitch, 3.2, zFront + 0.6);
  walkLines.push({ from: V(x0 - 2, 0, zFront + 1.9), to: V(x0 + (n - 1) * pitch + 2, 0, zFront + 1.9), group: 'endcaps' });
  if (n > 1) walkLines.push({ from: V(x0 + pitch / 2, 0, zFront - 0.5), to: V(x0 + pitch / 2, 0, zBack + 0.5), group: 'aisles' });
  if (n > 3) walkLines.push({ from: V(x0 + pitch * 2.5, 0, zBack + 0.5), to: V(x0 + pitch * 2.5, 0, zFront - 0.5), group: 'aisles' });
  if (drive) walkLines.push({ from: V(x0 - 2, 0, midZ), to: V(x0 + (n - 1) * pitch + 2, 0, midZ), group: 'aisles' });

  /* ---- coolers along the left wall ---- */
  if (!f.inTarget) {
    const coolLen = Math.min(7, D * 0.26);
    props.push({ kind: 'cooler', position: [left + 0.5, 0, front - 6 - coolLen / 2], rotationY: Math.PI / 2, group: 'aisles', args: { len: Number(coolLen.toFixed(1)) }, id: 'cooler' });
  }

  /* ---- pharmacy across the back right ---- */
  const rxW = t.footprint === 'S' ? 6 : t.footprint === 'M' ? 8.5 : 10;
  const rxX = right - rxW / 2 - 3;
  const rxZ = back + 3.4;
  props.push({ kind: 'rxCounter', position: [rxX, 0, rxZ], group: 'pharmacy', args: { w: rxW, windows: t.rxWindows }, id: 'rx-counter' });
  for (let i = 0; i < t.rxWindows; i++) {
    const x = rxX - rxW / 2 + ((i + 0.5) * rxW) / t.rxWindows;
    anchors[`rx.window[${i}]`] = V(x, 2.1, rxZ + 0.2);
  }
  anchors['rx.center'] = V(rxX, 3.5, rxZ);
  for (let i = 0; i < Math.floor(rxW / 3); i++) props.push({ kind: 'rxShelving', position: [rxX - rxW / 2 + 1.5 + i * 3.05, 0, back + 0.3], group: 'pharmacy', args: { len: 3 } });
  props.push({ kind: 'figure', position: [rxX - rxW / 4, 0, rxZ - 1.1], rotationY: 0, group: 'pharmacy', args: { seed: 1 } }); // pharmacist
  props.push({ kind: 'figure', position: [rxX + rxW / 4, 0, rxZ - 1.3], rotationY: 0.3, group: 'pharmacy', args: { seed: 0 } }); // technician
  const rxLine = Math.min(5, 2 + Math.round((store.story.rxBacklog ?? 0) * 3));
  const pickX = anchors[`rx.window[${Math.min(1, t.rxWindows - 1)}]`].x;
  for (let q = 0; q < rxLine; q++) props.push({ kind: 'figure', position: [pickX + (q % 2) * 0.2, 0, rxZ + 1.1 + q * 0.95], rotationY: Math.PI, group: 'pharmacy', args: { seed: q } });
  props.push({ kind: 'waitingChairs', position: [rxX - rxW / 2 - 1.6, 0, rxZ + 2.6], rotationY: Math.PI / 2, group: 'pharmacy' });
  props.push({ kind: 'waitingChairs', position: [rxX - rxW / 2 - 1.6, 0, rxZ + 0.6], rotationY: Math.PI / 2, group: 'pharmacy' });
  walkLines.push({ from: V(rxX - rxW / 2, 0, rxZ + 3.2), to: V(rxX + rxW / 2, 0, rxZ + 3.2), group: 'pharmacy' });
  if (f.driveThru) {
    const dz = back + 3.4;
    slabs.push({ size: [1.4, 1.2, 0.1], position: [right + 0.62, 1.0, dz], group: 'pharmacy', fill: false }); // the window
    slabs.push({ size: [6, 0.2, D + 6], position: [right + 4.2, -0.5, 0], group: 'pharmacy' }); // the lane
    props.push({ kind: 'canopy', position: [right + 3.4, 0, dz], group: 'pharmacy', args: { w: 5, d: 4.4 } });
    props.push({ kind: 'car', position: [right + 2.6, 0, dz], group: 'pharmacy' });
    if ((store.story.rxBacklog ?? 0) > 0.4) props.push({ kind: 'car', position: [right + 2.7, 0, dz - 5.6], group: 'pharmacy' });
    anchors['rx.drive'] = V(right + 3.4, 3.7, dz);
  }

  /* ---- MinuteClinic: a room in the back left corner ---- */
  const clinicW = 4.6;
  if (f.minuteClinic) {
    const cx = left + clinicW / 2;
    const cz = back + clinicW / 2;
    slabs.push({ size: [clinicW, 2.7, 0.12], position: [cx, 0, back + clinicW], group: 'services' });
    slabs.push({ size: [0.12, 2.7, clinicW], position: [left + clinicW, 0, cz], group: 'services' });
    slabs.push({ size: [1.0, 2.1, 0.16], position: [cx + 0.8, 0, back + clinicW], group: 'services', fill: false }); // door
    props.push({ kind: 'deskSmall', position: [cx - 0.6, 0, cz - 0.6], rotationY: Math.PI / 2, group: 'services' });
    props.push({ kind: 'waitingChairs', position: [cx, 0, back + clinicW + 0.9], rotationY: Math.PI, group: 'services' });
    props.push({ kind: 'figure', position: [cx + 0.5, 0, back + clinicW + 1.5], rotationY: Math.PI, group: 'services', args: { seed: 2 } });
    anchors['clinic.door'] = V(cx + 0.8, 3.0, back + clinicW + 0.2);
  }

  /* ---- photo counter and kiosks on the right wall, toward the front ---- */
  if (f.photoLab) {
    const pz = front - (t.footprint === 'S' ? 7.2 : 8.4);
    props.push({ kind: 'serviceCounter', position: [right - 0.9, 0, pz], rotationY: -Math.PI / 2, group: 'services', args: { w: 2.8 }, id: 'photo-counter' });
    for (let i = 0; i < 2; i++) {
      props.push({ kind: 'photoKiosk', position: [right - 0.6, 0, pz - 2.6 - i * 1.3], rotationY: -Math.PI / 2, group: 'services', id: `kiosk-${i + 1}` });
      anchors[`photo.kiosk[${i}]`] = V(right - 0.9, 1.9, pz - 2.6 - i * 1.3);
    }
    props.push({ kind: 'figure', position: [right - 2.2, 0, pz + 0.2], rotationY: Math.PI / 2, group: 'services', args: { seed: 1 } });
    anchors['photo.counter'] = V(right - 1.2, 2.2, pz);
  }
  if (f.photoLab || f.minuteClinic) anchors['services.center'] = f.photoLab ? V(right - 1.4, 3.2, anchors['photo.counter'].z - 1.4) : anchors['clinic.door'].clone().setY(3.4);

  /* ---- locked cases: right wall behind the photo counter, then the back wall left of the pharmacy ---- */
  const lkStart = f.photoLab ? anchors['photo.counter'].z - 5.6 : front - 7.5;
  const lkEnd = back + 6.2;
  let placed = 0;
  for (let z = lkStart; z >= lkEnd && placed < t.lockedCases; z -= 1.95) {
    props.push({ kind: 'lockedCase', position: [right - 0.15, 0, z], rotationY: -Math.PI / 2, group: 'locked', args: { seed: placed }, id: `case-${placed + 1}` });
    anchors[`locked.case[${placed}]`] = V(right - 0.6, 2.35, z);
    placed++;
  }
  const backStart = left + (f.minuteClinic ? clinicW + 1.6 : 1.6);
  for (let x = backStart; x < rxX - rxW / 2 - 2.6 && placed < t.lockedCases; x += 1.95) {
    props.push({ kind: 'lockedCase', position: [x, 0, back - 0.2], rotationY: 0, group: 'locked', args: { seed: placed }, id: `case-${placed + 1}` });
    anchors[`locked.case[${placed}]`] = V(x, 2.35, back + 0.3);
    placed++;
  }
  // Anything left goes on the front ends of the last runs, facing the cross aisle.
  for (let i = n - 1; i >= 0 && placed < t.lockedCases; i--) {
    const x = x0 + i * pitch + pitch / 2;
    if (x > right - 2.4) continue;
    props.push({ kind: 'lockedCase', position: [x, 0, zBack - 1.2], rotationY: 0, group: 'locked', args: { seed: placed }, id: `case-${placed + 1}` });
    anchors[`locked.case[${placed}]`] = V(x, 2.35, zBack - 0.8);
    placed++;
  }
  const lk0 = anchors['locked.case[0]'];
  const lkWallCount = Object.keys(anchors).filter((k) => k.startsWith('locked.case[') && anchors[k].x > right - 1).length;
  const lkMidZ = lkWallCount ? lk0.z - ((lkWallCount - 1) * 1.95) / 2 : lk0.z;
  anchors['locked.center'] = V(lk0.x, 3.4, lkMidZ);
  // Shoppers standing at the cases, waiting: more of them where response is slow.
  const waiting = Math.min(placed, 1 + Math.round((store.story.lockedSlow ?? 0) * 2.4));
  for (let i = 0; i < waiting; i++) {
    const a = anchors[`locked.case[${(i * 2) % placed}]`];
    const wall = a.x > right - 1;
    props.push({ kind: 'figure', position: [a.x + (wall ? -0.9 : 0.2), 0, a.z + (wall ? 0.15 : 1.0)], rotationY: wall ? Math.PI / 2 : Math.PI, group: 'locked', args: { seed: i } });
  }

  /* ---- upper level (multi-level stores): a mezzanine over the back half, reached by escalator ---- */
  if (f.multiLevel) {
    const y2 = roofY + 0.25;
    const depth2 = D * 0.46;
    slabs.push({ size: [W + 1, 0.25, depth2], position: [0, y2 - 0.25, back + depth2 / 2], group: 'shell', fill: false });
    slabs.push({ size: [W + 1, 0.3, depth2], position: [0, y2 + roofY, back + depth2 / 2], group: 'shell', fill: false });
    slabs.push({ size: [W + 1, roofY, 0.25], position: [0, y2, back - 0.6], group: 'shell', fill: false });
    for (let i = 0; i < 4; i++) props.push({ kind: 'gondola', position: [left + 7 + i * ((W - 14) / 3), y2, back + depth2 / 2 - 0.5], rotationY: Math.PI / 2, group: 'shell', args: { len: Number((depth2 - 5).toFixed(1)), seed: 60 + i, gaps: 0.05 } });
    props.push({ kind: 'escalator', position: [left + 3.2, 0, back + depth2 + 3.6], group: 'shell', args: { rise: y2, run: 7.2 } });
    anchors['level2'] = V(left + 3.2, y2 + 1.6, back + depth2 - 0.5);
  }

  /* ---- roof plant ---- */
  if (!f.multiLevel && !f.inTarget) {
    const rtuN = t.footprint === 'S' ? 1 : t.footprint === 'M' ? 2 : 3;
    for (let i = 0; i < rtuN; i++) props.push({ kind: 'rtu', position: [left + 6 + (i * (W - 12)) / Math.max(1, rtuN - 1), roofY + 0.15, back + D * 0.32], group: 'shell', id: `rtu-${i}` });
  }

  /* ---- floor spots: where condition alerts can sit ---- */
  const runX = (i: number) => x0 + Math.min(n - 1, i) * pitch + pitch / 2;
  const spots: [number, number][] = [
    [entX, front - 1.6],
    [hasFront ? anchors['checkout.center'].x + 2.5 : entX + 3, front - 5.6],
    [runX(1), midZ],
    [left + 2.6, front - 7.2],
    [runX(3), zBack + 1.2],
    [hasFront ? anchors['seasonal.center'].x : right - 4, front - 5.8],
    [rxX, rxZ + 3.6],
    [runX(5), zFront - 1.2],
    [right - 3.2, f.photoLab ? anchors['photo.counter'].z : front - 8],
    [left + 6, back + 1.8],
  ];
  for (let i = 0; i < SPOT_COUNT; i++) anchors[`spot[${i}]`] = V(spots[i][0], 0.9, spots[i][1]);
  anchors['floor.center'] = V(xMid - pitch, roofY + 1.4, midZ - 1);

  /* ---- ambient life in the aisles ---- */
  const figN = t.footprint === 'S' ? 3 : t.footprint === 'M' ? 6 : 9;
  for (let i = 0; i < figN; i++) {
    const x = x0 + ((i * 2 + 1) % n) * pitch + (i % 2 ? 0.9 : -0.9);
    const z = zBack + 1 + r() * (zFront - zBack - 2);
    props.push({ kind: 'figure', position: [x, 0, z], rotationY: i % 2 ? -Math.PI / 2 : Math.PI / 2, group: 'aisles', args: { seed: i } });
  }

  /* ---- dolly path ---- */
  const coX = hasFront ? anchors['checkout.center'].x : entX;
  const stops: DollyStop[] = [
    { id: 'approach', label: f.inTarget ? 'From the host store' : 'Storefront', camera: V(-W * 0.06, W * 0.34 + 3, front + W * 0.72 + 10), target: V(0, 1.0, front - D * 0.3) },
    { id: 'entrance', label: 'Entrance', camera: V(entX - 3.5, 3.6, front + 10.5), target: V(entX, 1.5, front - 1) },
    ...(hasFront
      ? [
          { id: 'checkout', label: 'Front checkout', camera: V(coX + 2.5, 5.4, front + 8.5), target: V(coX, 1.0, frontZ - 0.6) },
          { id: 'seasonal', label: 'Seasonal aisle', camera: V(anchors['seasonal.center'].x - 4.5, 4.2, front + 5.5), target: V(anchors['seasonal.center'].x, 1.0, seasZ) },
        ]
      : []),
    { id: 'aisles', label: 'Aisles and end caps', camera: V(xMid + W * 0.1, 8.6, zFront + 9.5), target: V(xMid, 0.8, midZ) },
    { id: 'locked', label: 'Locked cases', camera: V(lk0.x - 9, 3.6, lkMidZ + 4.2), target: V(lk0.x - 0.4, 1.3, lkMidZ) },
    { id: 'pharmacy', label: 'Pharmacy', camera: V(rxX - 4.5, 4.4, rxZ + 10), target: V(rxX, 1.2, rxZ - 0.2) },
    ...(anchors['services.center'] ? [{ id: 'services', label: f.photoLab ? 'Photo' : 'MinuteClinic', camera: V(anchors['services.center'].x + (f.photoLab ? -8.5 : 8), 3.8, anchors['services.center'].z + 5), target: V(anchors['services.center'].x, 1.1, anchors['services.center'].z) }] : []),
    { id: 'overview', label: 'Whole store', camera: V(-W * 0.12, W * 0.92, front + W * 0.3), target: V(0, 0, -1.5) },
  ];

  const zoneFrames: Record<string, ZoneFrame> = {
    entrance: { camera: V(entX + 4.5, 4.4, front + 11.5), target: V(entX, 1.4, front - 2) },
    aisles: { camera: V(xMid + W * 0.14, 10.5, zFront + 9), target: V(xMid, 0.6, midZ - 0.5) },
    endcaps: { camera: V(xMid - 5, 4.8, zFront + 9), target: V(xMid, 1.2, zFront + 0.8) },
    locked: { camera: V(lk0.x - (lk0.x > right - 1 ? 9.5 : 2), 3.8, lkMidZ + (lk0.x > right - 1 ? 3.6 : 9)), target: V(lk0.x - 0.4, 1.3, lkMidZ) },
    pharmacy: { camera: V(rxX - 5, 4.8, rxZ + 10.5), target: V(rxX + (f.driveThru ? 1.5 : 0), 1.2, rxZ) },
    floor: { camera: V(-W * 0.1, W * 0.98, front + W * 0.22), target: V(0, 0, -1) },
  };
  if (hasFront) {
    zoneFrames.checkout = { camera: V(coX + 3, 5.8, front + 9), target: V(coX, 1.0, frontZ - 0.8) };
    zoneFrames.seasonal = { camera: V(anchors['seasonal.center'].x - 5, 4.6, front + 6.5), target: V(anchors['seasonal.center'].x, 1.0, seasZ) };
  }
  if (anchors['services.center']) zoneFrames.services = { camera: V(anchors['services.center'].x + (f.photoLab ? -9 : 8.5), 4.0, anchors['services.center'].z + 5.5), target: V(anchors['services.center'].x, 1.1, anchors['services.center'].z) };

  return { W, D, roofY, props, slabs, anchors, walkLines, stops, zoneFrames, runs };
}

/** Resolve an anchor key, expanding `[*]` to every indexed match. */
export function resolveAnchors(layout: StoreLayout, key: string): { key: string; position: THREE.Vector3 }[] {
  if (key.endsWith('[*]')) {
    const base = key.slice(0, -3);
    return Object.entries(layout.anchors)
      .filter(([k]) => k.startsWith(base + '['))
      .map(([k, position]) => ({ key: k, position }));
  }
  const p = layout.anchors[key];
  return p ? [{ key, position: p }] : [];
}
