import { useMemo, useRef, useEffect } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { LineArt } from '../three/lineart/LineArt';
import * as P from '../three/props/geometry';
import type { PlacedProp, StoreLayout } from './layout';
import { Rings, type RingSource } from '../three/beacons/Rings';
import { BeaconMarker } from '../three/beacons/BeaconMarker';
import type { Beacon } from './beacons';
import type { ZoneSnapshot } from '../data/metrics';
import type { ConditionAlert } from '../data/domain';
import { useApp } from '../state/store';
import { focusGroup } from '../three/lineart/registry';
import { zonesFor } from '../data/metrics';
import { storeById } from '../data/stores';
import { resolveAnchors } from './layout';
import { HoverCard } from '../ui/HoverCard';
import { BeaconLabels } from '../ui/BeaconLabels';

const CURVED: Record<string, { threshold: number; silhouette: boolean }> = {
  figure: { threshold: 30, silhouette: true },
  tree: { threshold: 58, silhouette: true },
  car: { threshold: 24, silhouette: true },
  planter: { threshold: 40, silhouette: true },
  rtu: { threshold: 30, silhouette: false },
  bollard: { threshold: 30, silhouette: true },
  cart: { threshold: 30, silhouette: false },
};

function geometryFor(p: PlacedProp): THREE.BufferGeometry {
  const a = p.args ?? {};
  switch (p.kind) {
    case 'gondola':
      return P.gondola(Number(a.len ?? 8), Number(a.seed ?? 0), Number(a.gaps ?? 0.08));
    case 'endCap':
      return P.endCap(Number(a.seed ?? 0), Number(a.gaps ?? 0.06));
    case 'lockedCase':
      return P.lockedCase(Number(a.seed ?? 0));
    case 'register':
      return P.register();
    case 'selfCheckout':
      return P.selfCheckout();
    case 'rxCounter':
      return P.rxCounter(Number(a.w ?? 9), Number(a.windows ?? 3));
    case 'rxShelving':
      return P.rxShelving(Number(a.len ?? 3));
    case 'cooler':
      return P.cooler(Number(a.len ?? 4));
    case 'photoKiosk':
      return P.photoKiosk();
    case 'serviceCounter':
      return P.serviceCounter(Number(a.w ?? 3));
    case 'waitingChairs':
      return P.waitingChairs();
    case 'seasonalBay':
      return P.seasonalBay(Number(a.seed ?? 0));
    case 'basketStack':
      return P.basketStack();
    case 'cart':
      return P.cart();
    case 'wetFloorSign':
      return P.wetFloorSign();
    case 'escalator':
      return P.escalator(Number(a.rise ?? 4.4), Number(a.run ?? 8));
    case 'canopy':
      return P.canopy(Number(a.w ?? 5), Number(a.d ?? 4));
    case 'planter':
      return P.planter();
    case 'bench':
      return P.bench();
    case 'deskSmall':
      return P.deskSmall();
    case 'figure':
      return P.figure(Number(a.seed ?? 0));
    case 'tree':
      return P.tree(Number(a.seed ?? 0));
    case 'car':
      return P.car();
    case 'rtu':
      return P.rtu();
    case 'pallet':
      return P.pallet(Number(a.stack ?? 2));
    case 'bollard':
      return P.bollard();
    case 'column':
      return P.column(Number(a.h ?? 4));
  }
}

const EMPHASIS = new Set(['figure', 'tree', 'car', 'lockedCase', 'register', 'selfCheckout', 'rxCounter', 'endCap', 'seasonalBay', 'photoKiosk', 'serviceCounter', 'bollard', 'planter', 'cart', 'wetFloorSign']);

/** Shaded colours the vision-system capture renders each prop with (the twin itself stays line-art). */
const TINT: Record<PlacedProp['kind'], string> = {
  gondola: '#e6e3dd',
  endCap: '#ece8e0',
  lockedCase: '#c9d2d8',
  register: '#e3dfd8',
  selfCheckout: '#d7dade',
  rxCounter: '#eeeae4',
  rxShelving: '#d9d6d0',
  cooler: '#bfc8cf',
  photoKiosk: '#d2d5d9',
  serviceCounter: '#e6e3dd',
  waitingChairs: '#69727c',
  seasonalBay: '#eae2d4',
  basketStack: '#8a2f2f',
  cart: '#aeb3b8',
  wetFloorSign: '#e2b93b',
  escalator: '#b9bdc2',
  canopy: '#d9d7d3',
  planter: '#6f8a5f',
  bench: '#a8916f',
  deskSmall: '#ece9e4',
  figure: '#8d9299',
  tree: '#5c7d55',
  car: '#9ea3a8',
  rtu: '#b5b9bd',
  pallet: '#b48a5c',
  bollard: '#4f5459',
  column: '#e4e2de',
};

function slabTint(s: StoreLayout['slabs'][number]) {
  if (s.group === 'lot') return '#a9a8a5';
  if (s.fill === false) return '#dfe4ea';
  if (s.size[1] <= 0.5 && s.size[2] > 5) return '#cfcbc4'; // floor
  if (s.size[1] >= 3) return '#ecebe7'; // wall
  return '#e0dedb'; // sills, trim
}

function Prop({ p }: { p: PlacedProp }) {
  const geometry = useMemo(() => geometryFor(p), [p]);
  const c = CURVED[p.kind];
  return <LineArt geometry={geometry} position={p.position} rotation={[0, p.rotationY ?? 0, 0]} group={p.group} level={EMPHASIS.has(p.kind) ? 'emphasis' : 'structure'} threshold={c?.threshold ?? 40} silhouette={c?.silhouette ?? false} tint={TINT[p.kind]} />;
}

/** Customers drifting along browsing lines. Pure ambience; busier at the evening peak. */
function AmbientFigures({ layout }: { layout: StoreLayout }) {
  const refs = useRef<THREE.Group[]>([]);
  const walkers = useMemo(() => layout.walkLines.slice(0, 8).map((line, i) => ({ line, phase: (i * 0.41) % 1, speed: 0.01 + (i % 3) * 0.004, dir: i % 2 ? 1 : -1 })), [layout]);
  const geos = useMemo(() => [P.figure(0), P.figure(1), P.figure(2)], []);
  useFrame((_, dt) => {
    const hour = useApp.getState().hour;
    const busy = 0.5 + 0.9 * Math.exp(-0.5 * ((hour - 17.5) / 2.2) ** 2) + 0.4 * Math.exp(-0.5 * ((hour - 12.5) / 1.6) ** 2);
    walkers.forEach((w, i) => {
      w.phase = (w.phase + dt * w.speed * busy + 1) % 1;
      const g = refs.current[i];
      if (!g) return;
      const t = w.dir > 0 ? w.phase : 1 - w.phase;
      g.position.lerpVectors(w.line.from, w.line.to, t);
      const dx = w.line.to.x - w.line.from.x;
      const dz = w.line.to.z - w.line.from.z;
      g.rotation.y = Math.atan2(dx, dz) * (w.dir > 0 ? 1 : 1) + (w.dir > 0 ? 0 : Math.PI);
    });
  });
  return (
    <>
      {walkers.map((w, i) => (
        <group key={i} ref={(el) => el && (refs.current[i] = el)}>
          <LineArt geometry={geos[i % 3]} group={w.line.group} level="emphasis" threshold={30} silhouette tint={TINT.figure} />
        </group>
      ))}
    </>
  );
}

export interface StoreTwinProps {
  layout: StoreLayout;
  snaps: Record<string, ZoneSnapshot>;
  beacons: Beacon[];
  /** Open floor-condition alerts: drawn in place so the camera frame has something to see. */
  alerts: ConditionAlert[];
}

/** A spill is a puddle and a wet-floor sign; trash is a few scraps. Small, flat, and in the same hairline grammar. */
function ConditionMarks({ layout, alerts }: { layout: StoreLayout; alerts: ConditionAlert[] }) {
  return (
    <>
      {alerts
        .filter((a) => a.status !== 'cleared')
        .map((a) => {
          const p = layout.anchors[`spot[${a.spot}]`];
          if (!p) return null;
          if (a.type === 'spill')
            return (
              <group key={a.id}>
                <LineArt geometry={P.puddle()} position={[p.x, 0.01, p.z]} group="floor" level="emphasis" threshold={20} tint="#8fb3d1" />
                <LineArt geometry={P.wetFloorSign()} position={[p.x + 0.9, 0, p.z + 0.3]} rotation={[0, 0.5, 0]} group="floor" level="emphasis" tint="#e2b93b" />
              </group>
            );
          if (a.type === 'trash') return <LineArt key={a.id} geometry={P.debris()} position={[p.x, 0, p.z]} group="floor" level="emphasis" tint="#6b5a48" />;
          return null;
        })}
    </>
  );
}

export function StoreTwin({ layout, snaps, beacons, alerts }: StoreTwinProps) {
  const zoneId = useApp((s) => s.zoneId);
  const hover = useApp((s) => s.hoverBeacon);
  const focusZone = useApp((s) => s.focusZone);
  const setFixture = useApp((s) => s.setFixture);
  const setDrawerTab = useApp((s) => s.setDrawerTab);
  const storeId = useApp((s) => s.storeId);
  const zones = useMemo(() => {
    const st = storeId ? storeById(storeId) : undefined;
    return st ? zonesFor(st) : [];
  }, [storeId]);
  const setHover = useApp((s) => s.setHover);
  const setFocusPoint = useApp((s) => s.setFocusPoint);

  useEffect(() => {
    focusGroup(zoneId);
  }, [zoneId]);

  /** Double-click anywhere in the model: lean the camera into that spot and open the zone (and fixture) it belongs to. */
  const focusAt = (point: THREE.Vector3) => {
    let bestZone: string | null = null;
    let bestD = Infinity;
    let bestFixture: number | undefined;
    for (const z of zones) {
      for (const a of resolveAnchors(layout, z.anchor)) {
        const d = Math.hypot(a.position.x - point.x, a.position.z - point.z);
        if (d < bestD) {
          bestD = d;
          bestZone = z.id;
          bestFixture = undefined;
        }
      }
      for (const sub of z.subAnchors ?? [])
        for (const a of resolveAnchors(layout, sub)) {
          const d = Math.hypot(a.position.x - point.x, a.position.z - point.z);
          if (d < bestD) {
            bestD = d;
            bestZone = z.id;
            bestFixture = Number(a.key.match(/\[(\d+)\]/)?.[1] ?? NaN);
          }
        }
    }
    setFocusPoint([point.x, point.y, point.z]);
    if (bestZone && bestD < 9) {
      focusZone(bestZone);
      if (bestFixture !== undefined && !Number.isNaN(bestFixture) && bestD < 2.5) {
        setFixture(bestFixture);
        setDrawerTab('detail');
      }
    } else if (zoneId) focusZone(zoneId);
  };

  const ringSources = useMemo<RingSource[]>(() => beacons.map((b) => ({ id: b.id, position: b.position, urgency: b.urgency, radius: b.ringRadius })), [beacons]);
  const hovered = beacons.find((b) => b.id === hover);

  return (
    <group
      onDoubleClick={(e) => {
        e.stopPropagation();
        focusAt(e.point);
      }}
    >
      {layout.slabs.map((s, i) => (
        <LineArt key={`slab-${i}`} geometry={P.slab(...s.size)} position={s.position} group={s.group} threshold={40} fill={s.fill ?? true} tint={slabTint(s)} />
      ))}
      {layout.props.map((p, i) => (
        <Prop key={`${p.kind}-${i}`} p={p} />
      ))}
      <AmbientFigures layout={layout} />
      <ConditionMarks layout={layout} alerts={alerts} />
      <Rings sources={ringSources} />
      {beacons.map((b) => (
        <BeaconMarker
          key={b.id}
          position={b.position}
          kind="square"
          size={b.kind === 'zone' ? 0.9 : 0.6}
          onClick={(e) => {
            e.stopPropagation();
            focusZone(b.zoneId);
            if (b.fixtureIndex !== undefined) {
              setFixture(b.fixtureIndex);
              setDrawerTab('detail');
            }
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            setHover(b.id);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            setHover(null);
            document.body.style.cursor = '';
          }}
        />
      ))}
      <BeaconLabels beacons={beacons} snaps={snaps} />
      {hovered && <HoverCard beacon={hovered} snap={snaps[hovered.zoneId]} />}
    </group>
  );
}
