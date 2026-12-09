import { useCallback, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import conus from '../data/conus.json';
import { project } from './projection';
import { hairline } from '../three/lineart/registry';
import { Rings, type RingSource } from '../three/beacons/Rings';
import { BeaconMarker } from '../three/beacons/BeaconMarker';
import { useApp } from '../state/store';
import { EVENTS, WEATHER, FLU_LEVELS, fluLevel } from '../data/world';
import { MARKETS, matchesFilters, filterCount, describeStore } from '../data/stores';
import { aggregate, readKpi, KPI_META, statusOf, STATUS_LABEL, type StoreNode } from '../data/rollup';
import { roleById, inScope } from '../data/roles';
import { personFor } from '../data/people';
import { zoneForKpi } from '../data/links';
import { fmtHour } from '../data/metrics';
import { STYLE, ACCENT } from '../style/tokens';
import { Icon, StatusMark, fmtInt } from '../ui/kit';
import { LensNumber } from '../ui/Lens';
import { PersonChip } from '../ui/Reach';
import { MapLabels, type MapLabel } from './MapLabels';
import { StoreField } from './StoreField';

/**
 * National command view, drawn in the same hairline grammar. Lives in the
 * same canvas as the store twin so the fly-in is a single camera move.
 * The whole map is a group that scales around the selected store.
 */

function linesGeometry(lines: number[][][], y = 0) {
  const arr: number[] = [];
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = project(line[i][0], line[i][1], y);
      const b = project(line[i + 1][0], line[i + 1][1], y);
      arr.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  return new LineSegmentsGeometry().setPositions(arr);
}

export interface NationMapProps {
  nodes: StoreNode[];
  /** Current group scale (1 = national … 1000 = metres). Drives LOD. */
  scaleRef: React.MutableRefObject<number>;
  lod: 'cluster' | 'store' | 'hidden';
}

export function NationMap({ nodes, scaleRef, lod }: NationMapProps) {
  const overlays = useApp((s) => s.overlays);
  const filters = useApp((s) => s.filters);
  const mapLevel = useApp((s) => s.mapLevel);
  const roleId = useApp((s) => s.role);
  const page = useApp((s) => s.page);
  const mapFocus = useApp((s) => s.mapFocus);
  const view = useApp((s) => s.view);
  const storeId = useApp((s) => s.storeId);
  const scenarios = useApp((s) => s.scenarios);
  const flyIn = useApp((s) => s.flyIn);
  const setMapFocus = useApp((s) => s.setMapFocus);
  const setHover = useApp((s) => s.setHover);
  const hover = useApp((s) => s.hoverBeacon);

  const outline = useMemo(() => {
    const seg = new LineSegments2(linesGeometry(conus.outline as number[][][]), hairline('map', 'emphasis'));
    seg.computeLineDistances();
    return seg;
  }, []);
  const states = useMemo(() => {
    const seg = new LineSegments2(linesGeometry(conus.stateLines as number[][][]), hairline('map-states', 'structure', { opacity: 0.45 }));
    seg.computeLineDistances();
    return seg;
  }, []);

  const markersRef = useRef<THREE.Group>(null);
  const rootRef = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = scaleRef.current;
    if (markersRef.current) {
      markersRef.current.visible = s < 60;
      const sel = useApp.getState().storeId;
      const inv = 1 / s;
      markersRef.current.traverse((o) => {
        const id = (o.userData as { markerId?: string }).markerId;
        if (!id) return;
        o.scale.setScalar(inv);
        o.visible = s < 12 || id === sel;
      });
    }
  });

  const role = roleById(roleId);
  const visible = useCallback((n: StoreNode) => (filterCount(filters) ? matchesFilters(n.store, filters) : true), [filters]);
  // The seat's own stores carry the colour; everything else stays on the map as context.
  const spotlight = useCallback((n: StoreNode) => inScope(n.store, role.scope), [role]);
  const lead = role.focus[0];

  const shown = useMemo(() => nodes.filter(visible), [nodes, visible]);
  const drillables = useMemo(() => shown.filter((n) => n.store.drillable), [shown]);

  // Metro roll-ups for labels at national zoom.
  const metros = useMemo(() => {
    const byMarket = new Map<string, StoreNode[]>();
    for (const n of shown) byMarket.set(n.store.market, [...(byMarket.get(n.store.market) ?? []), n]);
    return MARKETS.filter((m) => byMarket.has(m.name)).map((m) => {
      const list = byMarket.get(m.name)!;
      return { market: m, list, position: project(m.lng, m.lat, 0.5), lead: aggregate(list, lead), attention: list.filter((n) => n.urgency > 0.6).length, mine: list.some(spotlight) };
    });
  }, [shown, lead, spotlight]);

  // Cold and flu: one mark per larger market, sized by activity level.
  const flu = useMemo(() => {
    const surge = scenarios.includes('fluSurge');
    return MARKETS.filter((m) => m.count >= 45).map((m) => ({ market: m, level: fluLevel(m.name, m.region, surge) }));
  }, [scenarios]);

  const ringSources = useMemo<RingSource[]>(() => {
    const hot = [...shown].filter((n) => !n.store.drillable && n.urgency > 0.72 && spotlight(n)).sort((a, b) => b.urgency - a.urgency).slice(0, 28);
    return [...drillables, ...hot].map((n) => ({ id: n.store.id, position: project(n.store.lng, n.store.lat, 0.6), urgency: n.urgency, radius: n.store.drillable ? 150 : 70 }));
  }, [shown, drillables, spotlight]);

  const showMarkers = view === 'nation' && lod !== 'hidden' && page === 'twin';

  const labels = useMemo<MapLabel[]>(() => {
    if (!showMarkers) return [];
    const out: MapLabel[] = [];
    for (const n of drillables) {
      const active = mapFocus === n.store.id || hover === n.store.id || storeId === n.store.id;
      out.push({ id: `st:${n.store.id}`, position: project(n.store.lng, n.store.lat, 0.5), title: n.store.name, detail: active ? n.headline : lod === 'cluster' ? undefined : 'Open the twin', priority: active ? 100 : spotlight(n) ? 85 : 78, kind: 'store', markerPx: 14 });
    }
    const focus = nodes.find((n) => n.store.id === mapFocus || n.store.id === hover);
    if (focus && !focus.store.drillable) out.push({ id: `st:${focus.store.id}`, position: project(focus.store.lng, focus.store.lat, 0.5), title: focus.store.name, detail: focus.headline, priority: 99, kind: 'store', markerPx: 6 });
    // Zoomed out, the map names only the featured stores; city names and counts arrive as you zoom in.
    const bigEnough = lod === 'cluster' ? (mapLevel === 0 ? 1e9 : 60) : 8;
    for (const m of metros) {
      if (m.list.length < bigEnough || Number.isNaN(m.lead)) continue;
      out.push({ id: `cl:${m.market.name}`, position: m.position, title: m.market.name, detail: `${fmtInt(m.list.length)} stores${m.attention ? ` · ${m.attention} need someone` : ''}`, priority: (m.mine ? 50 : 22) + Math.min(20, m.list.length / 20), kind: 'cluster', markerPx: 4 });
    }
    if (overlays.weather)
      for (const w of WEATHER) {
        const active = scenarios.includes(w.scenario);
        out.push({ id: w.id, position: project(w.polygon[2][0], w.polygon[2][1], 0.4), title: w.label, priority: active ? 70 : 30, kind: 'weather', accent: active, markerPx: 0 });
      }
    if (overlays.flu) for (const f of flu.filter((x) => x.level >= 4)) out.push({ id: `flu:${f.market.name}`, position: project(f.market.lng, f.market.lat, 0.3), title: `${FLU_LEVELS[f.level - 1]} cold and flu`, detail: f.market.name, priority: 34 + f.level, kind: 'event', markerPx: 10 });
    if (overlays.events) for (const e of EVENTS) out.push({ id: e.id, position: project(e.lng, e.lat, 0.4), title: e.name, detail: `${e.market} · ${e.when}`, priority: scenarios.includes('festival') ? 45 : 26, kind: 'event', markerPx: 6 });
    return out;
  }, [showMarkers, drillables, metros, mapFocus, hover, storeId, overlays, scenarios, lod, nodes, flu, lead, spotlight, mapLevel]);

  const onPick = useCallback((n: StoreNode | null) => n && setMapFocus(n.store.id), [setMapFocus]);
  const onOpen = useCallback((n: StoreNode | null) => n && flyIn(n.store.id), [flyIn]);
  const onHoverField = useCallback((n: StoreNode | null) => setHover(n ? n.store.id : null), [setHover]);

  return (
    <group ref={rootRef} name="map-root">
      <primitive object={states} />
      <primitive object={outline} />

      {overlays.weather && WEATHER.map((w) => <WeatherCell key={w.id} cell={w} active={scenarios.includes(w.scenario)} />)}

      {/* the estate */}
      {lod !== 'hidden' && <StoreField nodes={nodes} visible={visible} spotlight={spotlight} scaleRef={scaleRef} lod={lod} onPick={onPick} onOpen={onOpen} onHover={onHoverField} />}

      <group ref={markersRef}>
        <Rings sources={ringSources} />
        {overlays.flu &&
          flu
            .filter((f) => f.level >= 2)
            .map((f) => (
              <group key={f.market.name} position={project(f.market.lng, f.market.lat, 0.3)} userData={{ markerId: `flu:${f.market.name}` }}>
                {/* Level reads as size and weight: a faint ring for low, a filled disc for high. */}
                <mesh rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[4 + f.level * 3.2, 5.2 + f.level * 3.2, 32]} />
                  <meshBasicMaterial color={f.level >= 4 ? STYLE.text : STYLE.lineEmphasis} side={THREE.DoubleSide} transparent opacity={f.level >= 4 ? 0.9 : 0.5} />
                </mesh>
                {f.level >= 4 && (
                  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
                    <circleGeometry args={[4 + f.level * 3.2, 32]} />
                    <meshBasicMaterial color={STYLE.text} side={THREE.DoubleSide} transparent opacity={f.level === 5 ? 0.16 : 0.08} depthWrite={false} />
                  </mesh>
                )}
              </group>
            ))}
        {overlays.events &&
          EVENTS.map((e) => (
            <group key={e.id} position={project(e.lng, e.lat, 0.4)} userData={{ markerId: `ev:${e.id}` }}>
              <mesh rotation={[-Math.PI / 2, 0, 0]}>
                <ringGeometry args={[9, 11, 4, 1, Math.PI / 4]} />
                <meshBasicMaterial color={STYLE.lineEmphasis} side={THREE.DoubleSide} />
              </mesh>
            </group>
          ))}
        {/* the drillable twins are pills */}
        {drillables.map((n) => (
          <group key={n.store.id} position={project(n.store.lng, n.store.lat, 0.5)} userData={{ markerId: n.store.id }}>
            <BeaconMarker
              position={[0, 20, 0]}
              kind="pill"
              size={46}
              onClick={(e) => {
                e.stopPropagation();
                flyIn(n.store.id);
              }}
              onPointerOver={() => {
                setHover(n.store.id);
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHover(null);
                document.body.style.cursor = '';
              }}
            />
          </group>
        ))}
      </group>

      <MapLabels labels={labels} groupRef={rootRef} />

      {mapFocus && showMarkers && nodes.some((n) => n.store.id === mapFocus) && <KpiCard node={nodes.find((n) => n.store.id === mapFocus)!} onClose={() => setMapFocus(null)} />}
    </group>
  );
}

function KpiCard({ node, onClose }: { node: StoreNode; onClose: () => void }) {
  const p = project(node.store.lng, node.store.lat, 0.6);
  const flyIn = useApp((s) => s.flyIn);
  const openLens = useApp((s) => s.openLens);
  const roleId = useApp((s) => s.role);
  const hour = useApp((s) => s.hour);
  const role = roleById(roleId);
  const store = node.store;
  const worst = KPI_META[node.worst];
  const status = statusOf(worst, node.kpis[node.worst]);
  const kpis = role.focus.filter((k) => !Number.isNaN(node.kpis[k])).slice(0, 6);
  return (
    <Html position={p} zIndexRange={[60, 50]}>
      <div className="float" style={{ transform: 'translate(22px, -50%)', width: 318, padding: '13px 14px 12px', fontFamily: STYLE.font, color: STYLE.text }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.2 }}>{store.name}</div>
            <div className="tnum" style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 1 }}>
              #{store.number} · {store.district}
            </div>
          </div>
          <button className="btn ghost sm" onClick={onClose} aria-label="Close" style={{ padding: '0 6px' }}>
            <Icon name="close" size={14} />
          </button>
        </div>
        <div style={{ fontSize: 12.5, color: STYLE.textMuted, marginTop: 4 }}>{describeStore(store)}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, marginTop: 9 }}>
          <StatusMark status={status} size={8} />
          <span>
            {STATUS_LABEL[status]}: {node.headline}
          </span>
        </div>
        <div className="rule tnum" style={{ marginTop: 10, paddingTop: 10, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px 10px' }}>
          {kpis.map((k) => {
            const r = readKpi([node], k);
            return (
              <div key={k} style={{ minWidth: 0 }}>
                <LensNumber target={{ kpi: k, storeId: store.id }} style={{ fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em' }}>
                  {r.value}
                </LensNumber>
                <div style={{ fontSize: 11.5, color: STYLE.textMuted, display: 'flex', gap: 5, alignItems: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.status !== 'good' && <StatusMark status={r.status} size={6} />}
                  {r.meta.short}
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 11 }}>
          <PersonChip person={personFor(node.worst === 'waitRx' || node.worst === 'waitDrive' ? 'pharmacyManager' : 'storeManager', store)} context={{ storeId: store.id, zoneId: zoneForKpi(node.worst), kpi: node.worst, subject: `${worst.label} at ${store.name}`, body: `${node.headline} at ${store.name} #${store.number} as of ${fmtHour(hour)}.\n\nWhat do you need from me?`, attach: 'live camera frame' }} />
        </div>
        <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
          <button className="btn primary sm" onClick={() => flyIn(store.id, { zoneId: zoneForKpi(node.worst) })}>
            <Icon name="cube" size={13} color="#fff" />
            Open the twin
          </button>
          <button className="btn sm" onClick={() => openLens({ kpi: node.worst, storeId: store.id })}>
            <Icon name="chart" size={13} />
            {worst.short}
          </button>
        </div>
      </div>
    </Html>
  );
}

const paleFill = new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false });

function WeatherCell({ cell, active }: { cell: (typeof WEATHER)[number]; active: boolean }) {
  const shape = useMemo(() => {
    const s = new THREE.Shape(
      cell.polygon.map(([lng, lat]) => {
        const p = project(lng, lat);
        return new THREE.Vector2(p.x, -p.z);
      }),
    );
    return new THREE.ShapeGeometry(s);
  }, [cell]);
  const edge = useMemo(() => {
    const seg = new LineSegments2(linesGeometry([[...cell.polygon, cell.polygon[0]]], 0.2), hairline('map-weather', 'structure', { dashed: true, color: ACCENT, opacity: 0.5, dashSize: 18, gapSize: 14 }));
    seg.computeLineDistances();
    return seg;
  }, [cell]);
  const track = useMemo(() => {
    if (!cell.track) return null;
    const seg = new LineSegments2(linesGeometry([cell.track], 0.3), hairline('map-track', 'emphasis', { dashed: true, dashSize: 28, gapSize: 22 }));
    seg.computeLineDistances();
    return seg;
  }, [cell]);
  return (
    <group>
      {active && <mesh geometry={shape} material={paleFill} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.1, 0]} />}
      <primitive object={edge} />
      {track && <primitive object={track} />}
      {cell.track && (
        <group position={project(cell.track[cell.track.length - 1][0], cell.track[cell.track.length - 1][1], 0.5)}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[34, 37, 24]} />
            <meshBasicMaterial color={STYLE.lineEmphasis} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
    </group>
  );
}
