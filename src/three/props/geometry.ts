import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Original low-poly prop geometry for a retail pharmacy. Everything
 * is built from primitives so the edge pass reads as a sketch. Units: metres.
 */

const memo = new Map<string, THREE.BufferGeometry>();
function cached(key: string, build: () => THREE.BufferGeometry) {
  let g = memo.get(key);
  if (!g) {
    g = build();
    memo.set(key, g);
  }
  return g;
}

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.rotateX(rx);
  g.rotateY(ry);
  g.translate(x, y + h / 2, z);
  return g;
}
function cyl(r: number, h: number, x = 0, y = 0, z = 0, seg = 10, rx = 0, rz = 0) {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  g.rotateX(rx);
  g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}
function merge(parts: THREE.BufferGeometry[]) {
  const clean = parts.map((p) => {
    const q = p.index ? p.toNonIndexed() : p;
    for (const name of Object.keys(q.attributes)) if (name !== 'position' && name !== 'normal') q.deleteAttribute(name);
    return q;
  });
  const m = mergeGeometries(clean, false)!;
  m.computeVertexNormals();
  return m;
}

/**
 * Gondola run: double-sided shelving with a centre back panel, a base deck and four
 * shelves a side carrying product blocks. `gaps` (0..1) thins the product so an
 * out-of-stock aisle reads as one at a glance. Runs along local x.
 */
export function gondola(len = 8, seed = 0, gaps = 0.08) {
  return cached(`gondola:${len}:${seed}:${gaps.toFixed(2)}`, () => {
    const parts: THREE.BufferGeometry[] = [box(len, 1.72, 0.05), box(len, 0.16, 1.0)];
    let r = seed * 7919 + 13;
    const next = () => {
      r = (r * 9301 + 49297) % 233280;
      return r / 233280;
    };
    for (const side of [1, -1]) {
      for (let sh = 0; sh < 4; sh++) {
        const y = 0.18 + sh * 0.4;
        parts.push(box(len, 0.02, 0.4, 0, y, side * 0.24));
        for (let x = -len / 2 + 0.1; x < len / 2 - 0.3; ) {
          const w = 0.24 + next() * 0.34;
          const h = 0.16 + next() * 0.17;
          if (next() > gaps) parts.push(box(Math.min(w, len / 2 - x - 0.05), h, 0.26, x + w / 2, y + 0.02, side * 0.26));
          x += w + 0.05;
        }
      }
    }
    return merge(parts);
  });
}

/** End cap: a short single-sided bay facing out from the end of a run, with a header sign. */
export function endCap(seed = 0, gaps = 0.06) {
  return cached(`endcap:${seed}:${gaps.toFixed(2)}`, () => {
    const parts: THREE.BufferGeometry[] = [box(1.1, 1.7, 0.05, 0, 0, -0.22), box(1.1, 0.16, 0.5), box(1.1, 0.34, 0.04, 0, 1.72, -0.2)];
    let r = seed * 6007 + 5;
    const next = () => {
      r = (r * 9301 + 49297) % 233280;
      return r / 233280;
    };
    for (let sh = 0; sh < 4; sh++) {
      const y = 0.18 + sh * 0.38;
      parts.push(box(1.1, 0.02, 0.42, 0, y, 0));
      for (let c = 0; c < 4; c++) if (next() > gaps) parts.push(box(0.2, 0.2 + next() * 0.1, 0.24, -0.41 + c * 0.275, y + 0.02, 0.04));
    }
    return merge(parts);
  });
}

/** Locked display case: framed glass cabinet, three shelves of product, a lock box and a call-button post beside it. */
export function lockedCase(seed = 0) {
  return cached(`locked:${seed % 4}`, () => {
    const w = 1.3;
    const parts: THREE.BufferGeometry[] = [
      box(w, 0.3, 0.5), // plinth
      box(0.05, 1.6, 0.5, -w / 2 + 0.025, 0.3, 0), // frame sides
      box(0.05, 1.6, 0.5, w / 2 - 0.025, 0.3, 0),
      box(w, 0.06, 0.5, 0, 1.9, 0), // cap
      box(0.03, 1.6, 0.03, 0, 0.3, 0.235), // door mullion
      box(0.1, 0.14, 0.05, 0.12, 1.0, 0.26), // lock
      cyl(0.03, 1.15, w / 2 + 0.22, 0.575, 0.18, 8), // call-button post
      box(0.14, 0.14, 0.08, w / 2 + 0.22, 1.15, 0.18),
    ];
    for (let sh = 0; sh < 3; sh++) {
      const y = 0.42 + sh * 0.5;
      parts.push(box(w - 0.1, 0.02, 0.4, 0, y, 0));
      for (let c = 0; c < 5; c++) if ((seed + sh * 3 + c) % 7 !== 0) parts.push(box(0.15, 0.24 + ((seed + c) % 3) * 0.04, 0.2, -0.5 + c * 0.25, y + 0.02, 0));
    }
    return merge(parts);
  });
}

/** Staffed register: counter, screen on a pole, pin pad, bagging shelf. */
export function register() {
  return cached('register', () => merge([box(1.9, 0.92, 0.7), box(0.6, 0.06, 0.7, 1.25, 0.6, 0), cyl(0.02, 0.4, -0.5, 1.12, -0.1, 6), box(0.36, 0.26, 0.03, -0.5, 1.32, -0.1, 0.3), box(0.12, 0.05, 0.18, 0.3, 0.92, 0.2), box(0.5, 0.3, 0.3, -0.1, 0.92, -0.15)]));
}

/** Self-checkout kiosk: pedestal, angled screen, scanner bed, bag stand. */
export function selfCheckout() {
  return cached('sco', () => merge([box(0.6, 0.95, 0.55), box(0.42, 0.34, 0.04, 0, 1.15, -0.12, 0, -0.35), box(0.06, 0.24, 0.06, 0, 0.95, -0.2), box(0.5, 0.04, 0.45, 0.62, 0.62, 0), cyl(0.012, 0.9, 0.42, 0.45, 0.2, 6), cyl(0.012, 0.9, 0.82, 0.45, 0.2, 6), box(0.5, 0.5, 0.02, 0.62, 0.12, 0.2)]));
}

/** Pharmacy counter: base, privacy dividers between windows, a terminal a window, and the dropped header that says "pharmacy" in every store. */
export function rxCounter(w = 9, windows = 3) {
  return cached(`rx:${w}:${windows}`, () => {
    const parts: THREE.BufferGeometry[] = [box(w, 1.05, 0.75), box(w + 0.2, 0.05, 0.9, 0, 1.05, 0.04), box(w, 0.5, 0.12, 0, 2.55, 0.3)];
    for (let i = 0; i <= windows; i++) parts.push(box(0.04, 0.55, 0.7, -w / 2 + (i * w) / windows, 1.1, 0.04));
    for (let i = 0; i < windows; i++) {
      const x = -w / 2 + ((i + 0.5) * w) / windows;
      parts.push(box(0.36, 0.26, 0.03, x, 1.12, -0.18, 0, -0.2));
      parts.push(box(0.12, 0.05, 0.16, x + 0.35, 1.1, 0.2));
    }
    parts.push(cyl(0.03, 0.5, -w / 2 + 0.2, 2.3, 0.3, 6), cyl(0.03, 0.5, w / 2 - 0.2, 2.3, 0.3, 6));
    return merge(parts);
  });
}

/** Pharmacy bay shelving behind the counter: uprights and five shelves of small stock bottles. */
export function rxShelving(len = 3) {
  return cached(`rxshelf:${len}`, () => {
    const parts: THREE.BufferGeometry[] = [box(0.04, 2.0, 0.34, -len / 2, 0, 0), box(0.04, 2.0, 0.34, len / 2, 0, 0)];
    for (let s = 0; s < 5; s++) {
      const y = 0.22 + s * 0.38;
      parts.push(box(len, 0.02, 0.34, 0, y, 0));
      for (let b = 0; b < Math.floor(len / 0.3); b++) if ((b + s) % 5 !== 0) parts.push(box(0.2, 0.2, 0.2, -len / 2 + 0.2 + b * 0.3, y + 0.02, 0));
    }
    return merge(parts);
  });
}

/** Reach-in cooler run: carcass, kick plate, door mullions and handles. */
export function cooler(len = 4) {
  return cached(`cooler:${len}`, () => {
    const parts: THREE.BufferGeometry[] = [box(len, 2.05, 0.75), box(len, 0.22, 0.05, 0, 2.05, 0.35)];
    const doors = Math.max(2, Math.round(len / 0.8));
    for (let i = 0; i <= doors; i++) parts.push(box(0.04, 1.75, 0.04, -len / 2 + (i * len) / doors, 0.18, 0.38));
    for (let i = 0; i < doors; i++) parts.push(box(0.03, 0.5, 0.05, -len / 2 + ((i + 0.85) * len) / doors, 0.8, 0.41));
    return merge(parts);
  });
}

/** Photo kiosk: slim pedestal with a large touch screen and a print slot. */
export function photoKiosk() {
  return cached('photokiosk', () => merge([box(0.5, 1.0, 0.45), box(0.5, 0.4, 0.04, 0, 1.12, -0.05, 0, -0.3), box(0.3, 0.04, 0.1, 0, 0.8, 0.24)]));
}

/** Photo and service counter: a short counter with a printer behind it. */
export function serviceCounter(w = 3) {
  return cached(`svc:${w}`, () => merge([box(w, 1.0, 0.65), box(w + 0.1, 0.05, 0.75, 0, 1.0, 0), box(0.36, 0.26, 0.03, -w / 4, 1.07, -0.12, 0, -0.2), box(0.9, 0.7, 0.6, w / 4, 0, -1.1), box(0.9, 0.4, 0.5, w / 4, 0.7, -1.1)]));
}

/** Waiting chairs: a beam seat of three. */
export function waitingChairs() {
  return cached('chairs', () => {
    const parts: THREE.BufferGeometry[] = [box(1.7, 0.05, 0.06, 0, 0.3, 0)];
    for (let i = 0; i < 3; i++) {
      const x = -0.56 + i * 0.56;
      parts.push(box(0.48, 0.05, 0.46, x, 0.42, 0), box(0.48, 0.42, 0.05, x, 0.47, -0.2));
    }
    parts.push(box(0.05, 0.3, 0.4, -0.8, 0, 0), box(0.05, 0.3, 0.4, 0.8, 0, 0));
    return merge(parts);
  });
}

/** Seasonal bay: stepped table with a tall header frame. */
export function seasonalBay(seed = 0) {
  return cached(`seasonal:${seed % 3}`, () => {
    const parts: THREE.BufferGeometry[] = [box(1.8, 0.5, 1.0), box(1.5, 0.3, 0.7, 0, 0.5, -0.1), box(1.2, 0.3, 0.4, 0, 0.8, -0.2), cyl(0.02, 2.3, -0.85, 1.15, -0.45, 6), cyl(0.02, 2.3, 0.85, 1.15, -0.45, 6), box(1.74, 0.5, 0.03, 0, 1.8, -0.45)];
    for (let c = 0; c < 5; c++) {
      if ((seed + c) % 4 !== 0) parts.push(box(0.22, 0.22, 0.22, -0.7 + c * 0.35, 0.5, 0.32));
      if ((seed + c) % 5 !== 1) parts.push(box(0.2, 0.2, 0.2, -0.56 + c * 0.28, 0.8, 0.08));
      if (c < 4 && (seed + c) % 3 !== 2) parts.push(box(0.18, 0.26, 0.18, -0.42 + c * 0.28, 1.1, -0.2));
    }
    return merge(parts);
  });
}

/** Stack of hand baskets by the door. */
export function basketStack() {
  return cached('baskets', () => {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) parts.push(box(0.46 - i * 0.004, 0.09, 0.32, 0, 0.1 + i * 0.1, 0));
    parts.push(box(0.5, 0.1, 0.36));
    return merge(parts);
  });
}

/** Shopping cart: basket, handle, four castors. */
export function cart() {
  return cached('cart', () => merge([box(0.55, 0.42, 0.85, 0, 0.42, 0), box(0.5, 0.03, 0.8, 0, 0.2, 0), cyl(0.012, 0.56, 0, 0.98, -0.5, 6, 0, Math.PI / 2), cyl(0.05, 0.03, -0.22, 0.05, 0.34, 8, 0, Math.PI / 2), cyl(0.05, 0.03, 0.22, 0.05, 0.34, 8, 0, Math.PI / 2), cyl(0.05, 0.03, -0.22, 0.05, -0.34, 8, 0, Math.PI / 2), cyl(0.05, 0.03, 0.22, 0.05, -0.34, 8, 0, Math.PI / 2)]));
}

/** Wet-floor sign: the A-frame every shopper recognises. */
export function wetFloorSign() {
  return cached('wetfloor', () => merge([box(0.3, 0.62, 0.02, 0, 0, 0.1, 0, 0.16), box(0.3, 0.62, 0.02, 0, 0, -0.1, 0, -0.16)]));
}

/** A spill: a low irregular disc on the floor. */
export function puddle() {
  return cached('puddle', () => {
    const g = new THREE.CylinderGeometry(0.55, 0.6, 0.015, 9);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.22 * Math.sin(i * 2.3);
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * (2 - k) * 0.8);
    }
    return merge([g]);
  });
}

/** Trash and debris: a few scraps and a tipped cup. */
export function debris() {
  return cached('debris', () => merge([box(0.22, 0.03, 0.16, 0, 0, 0, 0.4), box(0.14, 0.05, 0.1, 0.3, 0, 0.12, 1.1), box(0.18, 0.02, 0.24, -0.22, 0, 0.2, 0.2), cyl(0.045, 0.12, 0.1, 0.045, -0.24, 8, Math.PI / 2)]));
}

/** Escalator to the upper level: a sloped truss with balustrades. */
export function escalator(rise = 4.4, run = 8) {
  return cached(`esc:${rise}:${run}`, () => {
    const len = Math.hypot(rise, run);
    const ang = Math.atan2(rise, run);
    const truss = new THREE.BoxGeometry(1.2, 0.5, len);
    truss.rotateX(-ang);
    truss.translate(0, rise / 2, 0);
    const rail = (x: number) => {
      const g = new THREE.BoxGeometry(0.06, 0.9, len);
      g.rotateX(-ang);
      g.translate(x, rise / 2 + 0.7, 0);
      return g;
    };
    return merge([truss, rail(-0.57), rail(0.57)]);
  });
}

/** Drive-thru canopy: four posts and a flat roof with a menu-board style panel. */
export function canopy(w = 5, d = 4) {
  return cached(`canopy:${w}:${d}`, () => merge([box(w, 0.25, d, 0, 3.1, 0), cyl(0.08, 3.1, -w / 2 + 0.3, 1.55, -d / 2 + 0.3, 8), cyl(0.08, 3.1, w / 2 - 0.3, 1.55, -d / 2 + 0.3, 8), cyl(0.08, 3.1, -w / 2 + 0.3, 1.55, d / 2 - 0.3, 8), cyl(0.08, 3.1, w / 2 - 0.3, 1.55, d / 2 - 0.3, 8)]));
}

export function planter() {
  return cached('planter', () => {
    const shrub = new THREE.IcosahedronGeometry(0.42, 1);
    shrub.translate(0, 0.9, 0);
    return merge([box(0.9, 0.5, 0.9), shrub]);
  });
}

export function bench() {
  return cached('bench', () => merge([box(1.8, 0.06, 0.48, 0, 0.42, 0), box(0.08, 0.42, 0.44, -0.75, 0, 0), box(0.08, 0.42, 0.44, 0.75, 0, 0)]));
}

export function deskSmall() {
  return cached('desk', () => merge([box(1.6, 0.05, 0.8, 0, 0.72, 0), box(0.06, 0.72, 0.7, -0.72, 0, 0), box(0.06, 0.72, 0.7, 0.72, 0, 0), box(0.4, 0.26, 0.03, 0.3, 0.9, -0.2, 0, -0.15), box(0.5, 0.42, 0.5, -0.2, 0, 0.7)]));
}

/** Human figure: capsule body, sphere head, two legs. Deliberately simple. */
export function figure(seed = 0) {
  return cached(`figure:${seed % 3}`, () => {
    const lean = ((seed % 3) - 1) * 0.06;
    const body = new THREE.CapsuleGeometry(0.17, 0.5, 4, 8);
    body.translate(lean, 1.15, 0);
    const head = new THREE.SphereGeometry(0.12, 10, 8);
    head.translate(lean * 1.5, 1.62, 0);
    return merge([body, head, cyl(0.06, 0.8, -0.09, 0.4, 0, 8), cyl(0.06, 0.8, 0.09, 0.4, 0, 8)]);
  });
}

/** Tree: trunk + three blobby canopy spheres. */
export function tree(seed = 0) {
  return cached(`tree:${seed % 2}`, () => {
    const s = 0.8 + (seed % 2) * 0.2;
    const a = new THREE.IcosahedronGeometry(1.3 * s, 1);
    a.translate(0, 3.6 * s, 0);
    const b = new THREE.IcosahedronGeometry(0.9 * s, 1);
    b.translate(-0.9 * s, 2.9 * s, 0.3);
    const c = new THREE.IcosahedronGeometry(1.0 * s, 1);
    c.translate(0.8 * s, 3.0 * s, -0.2);
    return merge([cyl(0.12, 2.6 * s, 0, 1.3 * s, 0, 8), a, b, c]);
  });
}

/** Car for the lot: body + cabin + four wheels. */
export function car() {
  return cached('car', () => {
    const body = box(1.8, 0.6, 4.3, 0, 0.35, 0);
    const cabin = new THREE.BoxGeometry(1.6, 0.55, 2.2);
    const p = cabin.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.7);
    cabin.translate(0, 1.2, -0.2);
    const wheels = [[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]].map(([x, z]) => cyl(0.32, 0.22, x, 0.32, z, 12, 0, Math.PI / 2));
    return merge([body, cabin, ...wheels]);
  });
}

/** Rooftop unit: box with a fan cylinder. */
export function rtu() {
  return cached('rtu', () => merge([box(1.8, 1.0, 1.3), cyl(0.4, 0.12, 0.3, 1.06, 0, 14), box(0.5, 0.35, 0.4, -0.5, 1.0, 0.25)]));
}

/** Pallet with a stack of cases. */
export function pallet(stack = 3) {
  return cached(`pallet:${stack}`, () => {
    const parts: THREE.BufferGeometry[] = [box(1.2, 0.14, 1.0)];
    for (let i = 0; i < stack; i++) parts.push(box(1.1 - i * 0.04, 0.32, 0.92 - i * 0.04, 0, 0.14 + i * 0.32, 0));
    return merge(parts);
  });
}

export function bollard() {
  return cached('bollard', () => cyl(0.12, 1.0, 0, 0.5, 0, 10));
}

export function slab(w: number, t: number, d: number) {
  return cached(`slab:${w}:${t}:${d}`, () => box(w, t, d));
}

export function column(h: number, s = 0.4) {
  return cached(`col:${h}:${s}`, () => box(s, h, s));
}

export { box as boxGeo, cyl as cylGeo, merge as mergeGeo };
