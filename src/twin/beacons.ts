import * as THREE from 'three';
import type { StoreConfig } from '../config/types';
import { activeScenariosFor, zonesFor, type ZoneSnapshot } from '../data/metrics';
import { resolveAnchors, type StoreLayout } from './layout';
import { lockedCases, shelfSections, servicePoints, conditionAlerts, CONDITION_LABEL, type ServicePointId } from '../data/domain';
import { clamp } from '../data/rng';

export interface Beacon {
  id: string;
  zoneId: string;
  position: THREE.Vector3;
  urgency: number;
  label: string;
  /** zone = primary clickable beacon; node = one case, bay, queue or alert. */
  kind: 'zone' | 'node';
  ringRadius: number;
  /** Index of the case / bay / queue / alert this beacon stands for (drives the detail tab's selection). */
  fixtureIndex?: number;
}

const SP_ANCHOR: Record<ServicePointId, string> = { manned: 'checkout.lane[0]', sco: 'sco.kiosk[0]', pickup: 'rx.window[1]', dropoff: 'rx.window[0]', drive: 'rx.drive', photo: 'photo.counter', clinic: 'clinic.door' };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/**
 * Beacons are derived, never hand-placed: zone anchors from config, then
 * whatever needs a hand inside each zone — a shopper waiting at a locked
 * case, a bay with holes, a queue past its promise, a spill on the floor —
 * and signal beacons when a signal is on.
 */
export function deriveBeacons(store: StoreConfig, layout: StoreLayout, snaps: Record<string, ZoneSnapshot>, scenarios: string[], hour: number, tick: number): Beacon[] {
  const out: Beacon[] = [];
  const at = (key: string) => layout.anchors[key];
  for (const z of zonesFor(store)) {
    const snap = snaps[z.id];
    if (!snap) continue;
    for (const a of resolveAnchors(layout, z.anchor)) out.push({ id: `${z.id}:${a.key}`, zoneId: z.id, position: a.position, urgency: snap.urgency, label: z.name, kind: 'zone', ringRadius: 2.2 + snap.urgency * 1.2 });

    if (z.panel === 'locked') {
      for (const c of lockedCases(store, snap, tick)) {
        const p = at(`locked.case[${c.index}]`);
        if (!p) continue;
        if (c.waitingNow !== null) out.push({ id: `locked:case${c.index}`, zoneId: z.id, position: p, urgency: clamp(0.35 + c.waitingNow / 180, 0, 1), label: `${c.name} · shopper waiting ${mmss(c.waitingNow)}`, kind: 'node', ringRadius: 1.2, fixtureIndex: c.index });
        else if (c.response > 150) out.push({ id: `locked:case${c.index}`, zoneId: z.id, position: p, urgency: 0.45, label: `${c.name} · ${c.response} s typical response`, kind: 'node', ringRadius: 1.0, fixtureIndex: c.index });
      }
    } else if (z.panel === 'shelf') {
      const prefix = z.id === 'aisles' ? 'aisle' : z.id === 'endcaps' ? 'endcap' : 'seasonal.bay';
      for (const s of shelfSections(store, z.id, snap, scenarios)) {
        const p = at(`${prefix}[${s.index}]`);
        if (!p) continue;
        const old = s.facings.filter((f) => f.status === 'old-set').length;
        const bad = s.empty + s.signIssues + old;
        if (bad < (z.id === 'aisles' ? 4 : 3) && !(s.header && s.header.status !== 'ok')) continue;
        const parts = [old ? 'still on previous set' : '', s.empty ? `${s.empty} empty` : '', s.signIssues ? `${s.signIssues} sign${s.signIssues > 1 ? 's' : ''} off` : ''].filter(Boolean);
        out.push({ id: `${z.id}:sec${s.index}`, zoneId: z.id, position: p, urgency: clamp(0.25 + bad * 0.08 + (old ? 0.25 : 0), 0, 0.9), label: `${s.label} · ${parts.join(' · ')}`, kind: 'node', ringRadius: 1.1, fixtureIndex: s.index });
      }
    } else if (z.panel === 'queue') {
      servicePoints(store, snaps, z.id).forEach((sp, i) => {
        if (sp.wait <= sp.target) return;
        const p = at(SP_ANCHOR[sp.id]) ?? at(SP_ANCHOR[sp.id].replace('[1]', '[0]'));
        if (!p) return;
        out.push({ id: `${z.id}:sp:${sp.id}`, zoneId: z.id, position: p, urgency: clamp(0.4 + (sp.wait - sp.target) / (sp.alert - sp.target) * 0.5, 0, 1), label: `${sp.label} · ${sp.wait.toFixed(1)} min wait · ${sp.inLine} in line`, kind: 'node', ringRadius: 1.2, fixtureIndex: i });
      });
    } else if (z.panel === 'conditions') {
      conditionAlerts(store, snap, hour, scenarios).forEach((al) => {
        if (al.status === 'cleared') return;
        const p = at(`spot[${al.spot}]`);
        if (!p) return;
        out.push({ id: `floor:${al.id}`, zoneId: z.id, position: p, urgency: al.type === 'spill' ? 0.85 : clamp(0.35 + al.openMin / 40, 0, 0.8), label: `${CONDITION_LABEL[al.type]} · ${al.where} · open ${al.openMin} min`, kind: 'node', ringRadius: al.type === 'spill' ? 1.4 : 1.0, fixtureIndex: al.spot });
      });
    }
  }
  for (const s of activeScenariosFor(store, scenarios)) {
    for (const eb of s.extraBeacons ?? []) {
      if (!snaps[eb.zone]) continue;
      for (const a of resolveAnchors(layout, eb.anchor)) {
        if (out.some((b) => b.kind === 'node' && b.position.equals(a.position))) continue; // a live beacon is already there
        out.push({ id: `${s.id}:${a.key}`, zoneId: eb.zone, position: a.position.clone().add(new THREE.Vector3(0, 0.5, 0)), urgency: 0.65, label: eb.label, kind: 'node', ringRadius: 1.4 });
      }
    }
  }
  return out;
}
