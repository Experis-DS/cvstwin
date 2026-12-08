import * as THREE from 'three';
import type { StoreConfig } from '../config/types';
import type { StoreLayout } from '../twin/layout';
import { ZONES, type ZoneSnapshot } from '../data/metrics';
import { lockedCases, shelfSection, servicePoints, conditionAlerts, isSignIssue, STATUS_TEXT, CONDITION_LABEL, type ServicePointId } from '../data/domain';

/**
 * The store's vision system, as the twin models it: a camera for every
 * case, bay, queue and floor spot, placed from the same parametric layout
 * as the fixtures — so a camera always looks at the thing the data
 * describes, in every store, without configuration.
 *
 * Detection points map what the detector would report (a shopper at a
 * case, an empty facing, a line, a spill) to the world position it would
 * draw its box around.
 */

export interface CameraSpec {
  /** Camera id, one family per zone: CAM 01 … CAM 09. */
  id: string;
  /** Preset for the case / bay / queue, e.g. "L3". */
  preset: string;
  zoneShort: string;
  /** What kind of camera would capture this in a store. */
  source: string;
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const PRESET: Record<string, string> = { entrance: 'D', checkout: 'Q', aisles: 'A', endcaps: 'E', seasonal: 'S', locked: 'L', pharmacy: 'R', services: 'P', floor: 'F' };
const SOURCE: Record<string, string> = { entrance: 'Door camera', checkout: 'Queue camera', aisles: 'Shelf-edge camera', endcaps: 'Ceiling dome', seasonal: 'Ceiling dome', locked: 'Case camera', pharmacy: 'Queue camera', services: 'Ceiling dome', floor: 'Ceiling dome' };
const SP_ANCHOR: Record<ServicePointId, string> = { manned: 'checkout.lane[0]', sco: 'sco.kiosk[0]', pickup: 'rx.window[1]', dropoff: 'rx.window[0]', drive: 'rx.drive', photo: 'photo.counter', clinic: 'clinic.door' };

const spAt = (layout: StoreLayout, id: ServicePointId) => layout.anchors[SP_ANCHOR[id]] ?? layout.anchors[SP_ANCHOR[id].replace('[1]', '[0]')];

export function cameraFor(layout: StoreLayout, store: StoreConfig, zoneId: string, index: number): CameraSpec | null {
  const zi = ZONES.findIndex((z) => z.id === zoneId);
  if (zi < 0) return null;
  const a = layout.anchors;
  const right = layout.W / 2;
  const base = { id: `CAM ${String(zi + 1).padStart(2, '0')}`, preset: `${PRESET[zoneId] ?? 'P'}${index + 1}`, zoneShort: ZONES[zi].short.toUpperCase(), source: SOURCE[zoneId] ?? 'Ceiling dome', fov: 54 };
  switch (zoneId) {
    case 'entrance': {
      const p = a['entrance.center'];
      return { ...base, fov: 62, position: V(p.x + 2.6, 3.5, p.z - 5.2), target: V(p.x, 1.1, p.z + 0.6) };
    }
    case 'checkout':
    case 'pharmacy':
    case 'services': {
      const sps = servicePointIds(store, zoneId);
      const id = sps[Math.min(index, sps.length - 1)];
      const p = id ? spAt(layout, id) : null;
      if (!p || !id) return null;
      if (id === 'drive') return { ...base, fov: 58, position: V(p.x + 4.6, 3.6, p.z + 6.5), target: V(p.x - 0.6, 0.9, p.z - 1) };
      if (id === 'photo') return { ...base, position: V(p.x - 4.4, 3.2, p.z + 3.2), target: V(p.x - 0.4, 1.0, p.z - 1) };
      if (id === 'clinic') return { ...base, position: V(p.x + 3.6, 3.2, p.z + 4.4), target: V(p.x, 1.0, p.z + 0.6) };
      if (zoneId === 'pharmacy') return { ...base, fov: 58, position: V(p.x - 3.2, 3.7, p.z + 6.4), target: V(p.x, 1.0, p.z + 0.8) };
      return { ...base, fov: 58, position: V(p.x + 2.6, 3.6, p.z - 5.4), target: V(p.x, 0.9, p.z - 1.0) };
    }
    case 'aisles': {
      const run = layout.runs[Math.min(index, layout.runs.length - 1)];
      if (!run) return null;
      return { ...base, fov: 56, position: V(run.x + 1.45, 2.5, run.z1 + 0.9), target: V(run.x + 0.3, 1.05, run.z1 - 2.6) };
    }
    case 'endcaps': {
      const p = a[`endcap[${index}]`];
      if (!p) return null;
      const dir = facing(layout, p);
      return { ...base, fov: 48, position: V(p.x + 1.2, 2.5, p.z + dir * 2.7), target: V(p.x, 1.05, p.z) };
    }
    case 'seasonal': {
      const p = a[`seasonal.bay[${index}]`];
      if (!p) return null;
      return { ...base, fov: 50, position: V(p.x - 1.5, 2.7, p.z - 3.1), target: V(p.x, 0.95, p.z) };
    }
    case 'locked': {
      const p = a[`locked.case[${index}]`];
      if (!p) return null;
      const wall = p.x > right - 1;
      return wall ? { ...base, fov: 52, position: V(p.x - 3.1, 2.7, p.z + 1.5), target: V(p.x + 0.2, 1.15, p.z) } : { ...base, fov: 52, position: V(p.x + 1.5, 2.7, p.z + 3.3), target: V(p.x, 1.15, p.z - 0.4) };
    }
    case 'floor': {
      const spot = layout.anchors[`spot[${index}]`];
      if (!spot) return null;
      return { ...base, fov: 56, position: V(spot.x + 1.8, 3.9, spot.z + 2.8), target: V(spot.x, 0, spot.z) };
    }
  }
  return null;
}

/** End caps on the front ends of the runs face the front (+z); the rest face the back. */
function facing(layout: StoreLayout, p: THREE.Vector3) {
  const z1 = layout.runs[0]?.z1 ?? 0;
  return p.z > z1 ? 1 : -1;
}

export function servicePointIds(store: StoreConfig, zoneId: string): ServicePointId[] {
  const f = store.features;
  if (zoneId === 'checkout') return store.template.selfCheckouts ? ['manned', 'sco'] : ['manned'];
  if (zoneId === 'pharmacy') return f.driveThru ? ['pickup', 'drive', 'dropoff'] : ['pickup', 'dropoff'];
  return [...(f.photoLab ? (['photo'] as ServicePointId[]) : []), ...(f.minuteClinic ? (['clinic'] as ServicePointId[]) : [])];
}

export interface DetectionPoint {
  id: string;
  label: string;
  detail?: string;
  /** act = needs a colleague; note = the detector reporting what it counts. */
  tone: 'act' | 'note';
  position: THREE.Vector3;
  /** Half-width of the box, metres; height is width × aspect. */
  radius: number;
  aspect: number;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** What the detector reports at a camera, as world points. Same data the drawer and the beacons read. */
export function detectionPoints(layout: StoreLayout, store: StoreConfig, zoneId: string, index: number, snaps: Record<string, ZoneSnapshot>, hour: number, scenarios: string[], tick: number): DetectionPoint[] {
  const a = layout.anchors;
  const right = layout.W / 2;
  const snap = snaps[zoneId];
  const out: DetectionPoint[] = [];
  switch (zoneId) {
    case 'entrance': {
      const p = a['entrance.center'];
      const perMin = Math.max(1, Math.round((snap?.byId.entries?.value ?? 60) / 60));
      out.push({ id: 'door', label: `Door line · in ${perMin} · out ${Math.max(0, perMin - 1)} this minute`, tone: 'note', position: V(p.x, 1.15, p.z + 0.9), radius: 1.9, aspect: 0.62 });
      break;
    }
    case 'locked': {
      const c = lockedCases(store, snap, tick)[index];
      const p = a[`locked.case[${index}]`];
      if (!c || !p) break;
      const wall = p.x > right - 1;
      out.push({ id: `case-${index}`, label: `${c.name} · locked`, tone: 'note', position: V(p.x + (wall ? 0.35 : 0), 1.15, p.z + (wall ? 0 : -0.45)), radius: 0.72, aspect: 1.35 });
      if (c.waitingNow !== null) out.push({ id: `shopper-${index}`, label: `Shopper waiting ${mmss(c.waitingNow)}`, detail: 'No colleague within 5 m', tone: 'act', position: V(p.x + (wall ? -0.55 : 0.2), 0.95, p.z + (wall ? 0.15 : 0.55)), radius: 0.42, aspect: 2.2 });
      break;
    }
    case 'aisles': {
      const run = layout.runs[Math.min(index, layout.runs.length - 1)];
      if (!run) break;
      const sec = shelfSection(store, zoneId, index, snap, scenarios);
      for (const f of sec.facings) {
        if (f.status === 'ok') continue;
        out.push({ id: f.id, label: `${f.status === 'empty' ? 'Empty' : isSignIssue(f.status) ? 'Tag' : 'Shelf'} · ${f.sku.split(' ').slice(0, 2).join(' ')}`, detail: STATUS_TEXT[f.status], tone: f.status === 'low' ? 'note' : 'act', position: V(run.x + 0.3, 1.5 - f.row * 0.4 + (isSignIssue(f.status) ? -0.14 : 0), run.z1 - 1.3 - f.col * 0.95), radius: isSignIssue(f.status) ? 0.12 : 0.2, aspect: isSignIssue(f.status) ? 0.5 : 1 });
      }
      break;
    }
    case 'endcaps': {
      const p = a[`endcap[${index}]`];
      if (!p) break;
      const dir = facing(layout, p);
      const sec = shelfSection(store, zoneId, index, snap, scenarios);
      if (sec.header && sec.header.status !== 'ok') out.push({ id: `hdr-${index}`, label: `Header sign ${sec.header.status}`, tone: 'act', position: V(p.x, 1.9, p.z - dir * 0.2), radius: 0.56, aspect: 0.34 });
      for (const f of sec.facings) {
        if (f.status === 'ok') continue;
        out.push({ id: f.id, label: `${f.status === 'empty' ? 'Empty' : isSignIssue(f.status) ? 'Tag' : 'Shelf'} · ${f.sku.split(' ').slice(0, 2).join(' ')}`, detail: STATUS_TEXT[f.status], tone: f.status === 'low' ? 'note' : 'act', position: V(p.x + dir * (-0.41 + f.col * 0.275), 1.46 - f.row * 0.38, p.z + dir * 0.05), radius: 0.13, aspect: 1 });
      }
      break;
    }
    case 'seasonal': {
      const p = a[`seasonal.bay[${index}]`];
      if (!p) break;
      const sec = shelfSection(store, zoneId, index, snap, scenarios);
      if (sec.header && sec.header.status !== 'ok') out.push({ id: `hdr-${index}`, label: `Header sign ${sec.header.status}`, tone: 'act', position: V(p.x, 2.05, p.z + 0.45), radius: 0.86, aspect: 0.3 });
      const old = sec.facings.filter((f) => f.status === 'old-set').length;
      if (old > 4) out.push({ id: `old-${index}`, label: 'Bay still on previous set', detail: `${old} of ${sec.facings.length} items not in the new set`, tone: 'act', position: V(p.x, 0.85, p.z - 0.1), radius: 0.95, aspect: 0.75 });
      else
        for (const f of sec.facings) {
          if (f.status === 'ok') continue;
          out.push({ id: f.id, label: `${f.status === 'empty' ? 'Empty' : isSignIssue(f.status) ? 'Tag' : 'Shelf'} · ${f.sku.split(' ').slice(0, 2).join(' ')}`, detail: STATUS_TEXT[f.status], tone: 'act', position: V(p.x + 0.6 - f.col * 0.4, 1.2 - f.row * 0.3, p.z - 0.3 + f.row * 0.2), radius: 0.14, aspect: 1 });
        }
      break;
    }
    case 'checkout':
    case 'pharmacy':
    case 'services': {
      const ids = servicePointIds(store, zoneId);
      const id = ids[Math.min(index, ids.length - 1)];
      const sp = servicePoints(store, snaps, zoneId).find((x) => x.id === id);
      const p = id ? spAt(layout, id) : null;
      if (!sp || !p) break;
      const late = sp.wait > sp.target;
      const label = `${sp.label} · ${sp.inLine} in line · ${sp.wait.toFixed(1)} min`;
      if (id === 'drive') out.push({ id: 'lane', label: `Drive-thru lane · ${Math.max(1, sp.inLine)} car${sp.inLine > 1 ? 's' : ''} · ${sp.wait.toFixed(1)} min`, tone: late ? 'act' : 'note', position: V(p.x - 0.8, 0.8, p.z - 1.6), radius: 1.5, aspect: 0.8 });
      else if (zoneId === 'pharmacy') out.push({ id: `line-${id}`, label, tone: late ? 'act' : 'note', position: V(p.x, 0.95, p.z + 2.6), radius: 0.9, aspect: 1.5 });
      else if (id === 'manned') out.push({ id: 'line-manned', label, tone: late ? 'act' : 'note', position: V(p.x, 0.95, p.z - 2.4), radius: 0.8, aspect: 1.6 });
      else if (id === 'sco') out.push({ id: 'line-sco', label, tone: late ? 'act' : 'note', position: V(p.x + 0.8, 0.95, p.z - 1.3), radius: 1.3, aspect: 0.9 });
      else out.push({ id: `line-${id}`, label, tone: late ? 'act' : 'note', position: V(p.x - (id === 'photo' ? 1.2 : 0), 0.95, p.z + (id === 'photo' ? 0.2 : 1.2)), radius: 0.8, aspect: 1.4 });
      break;
    }
    case 'floor': {
      // For the floor, the index is the spot the alert sits on.
      const target = conditionAlerts(store, snap, hour, scenarios).find((x) => x.spot === index);
      const p = a[`spot[${index}]`];
      if (!target || !p) break;
      out.push({ id: target.id, label: `${CONDITION_LABEL[target.type]} · open ${target.openMin} min`, detail: target.where, tone: target.status === 'cleared' ? 'note' : 'act', position: V(p.x, 0.12, p.z), radius: target.type === 'disorganized' ? 0.9 : 0.7, aspect: target.type === 'disorganized' ? 1.1 : 0.5 });
      break;
    }
  }
  return out;
}
