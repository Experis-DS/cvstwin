import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { STYLE } from '../style/tokens';
import { LineArtResolution } from '../three/lineart/LineArt';
import { StoreTwin } from '../twin/StoreTwin';
import { CameraRig } from '../twin/CameraRig';
import { VisionCapture } from '../twin/VisionCapture';
import { useApp } from '../state/store';
import { useStoreData } from './useStoreData';
import { NationMap } from '../map/NationMap';
import { project } from '../map/projection';
import { storeById } from '../data/stores';
import type { StoreNode } from '../data/rollup';
import { useWorldData } from './useWorldData';
import { nav, goNational, ladderClick, settleAfterDrag, zoomAtCursor, minZoom, ZOOM_MAX } from '../map/nav';
import { levelFor } from '../map/places';

/**
 * One canvas, two layers. The national map is a group scaled around the
 * selected store; flying in scales the map from km to metres while the
 * camera descends onto the store's first dolly stop. No cut.
 */

const MAP_CAM = new THREE.Vector3(420, 4700, 2250);
const MAP_TGT = new THREE.Vector3(420, 0, 230);
const FLY_SECONDS = 3.4;
const FAST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fast');
/** Map zoom range: 1 = whole nation, 26 ≈ one metro. */

export function Scene() {
  const storeId = useApp((s) => s.storeId);
  const view = useApp((s) => s.view);
  const focusZone = useApp((s) => s.focusZone);
  const { layout, snaps, beacons, alerts } = useStoreData(storeId);
  const { nodes } = useWorldData();
  const nodesRef = useRef<StoreNode[]>(nodes);
  nodesRef.current = nodes;
  const scaleRef = useRef(1);
  const [lod, setLod] = useState<'cluster' | 'store' | 'hidden'>('cluster');
  const [twinVisible, setTwinVisible] = useState(false);

  return (
    <Canvas
      flat
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true }}
      camera={{ position: MAP_CAM.toArray(), fov: 34, near: 0.5, far: 16000 }}
      onCreated={({ gl }) => gl.setClearColor(STYLE.bg)}
      onPointerMissed={() => {
        const st = useApp.getState();
        if (st.view === 'store' && st.zoneId && st.cameraMode !== 'orbit') focusZone(null);
        if (st.view === 'nation' && st.mapFocus && !st.hoverBeacon) st.setMapFocus(null);
      }}
      style={{ position: 'fixed', inset: 0 }}
    >
      <LineArtResolution />
      <MapLayer scaleRef={scaleRef} onLod={setLod} onTwinVisible={setTwinVisible}>
        {view !== 'store' && <NationMap nodes={nodes} scaleRef={scaleRef} lod={lod} />}
      </MapLayer>
      {layout && snaps && (view === 'store' || twinVisible) && <StoreTwin layout={layout} snaps={snaps} beacons={beacons} alerts={alerts} />}
      {layout && view === 'store' && <CameraRig layout={layout} />}
      {layout && view === 'store' && <VisionCapture layout={layout} />}
      {view !== 'store' && <MapCamera scaleRef={scaleRef} layoutStop={layout?.stops[0] ?? null} nodesRef={nodesRef} />}
    </Canvas>
  );
}

function MapLayer({ children, scaleRef, onLod, onTwinVisible }: { children: React.ReactNode; scaleRef: React.MutableRefObject<number>; onLod: (l: 'cluster' | 'store' | 'hidden') => void; onTwinVisible: (v: boolean) => void }) {
  const g = useRef<THREE.Group>(null);
  const lodRef = useRef<'cluster' | 'store' | 'hidden'>('cluster');
  const twinRef = useRef(false);
  useFrame(() => {
    const app = useApp.getState();
    const s = scaleRef.current;
    if (!g.current) return;
    const store = app.storeId ? storeById(app.storeId) : null;
    const origin = store && app.view !== 'nation' ? project(store.lng, store.lat) : new THREE.Vector3();
    g.current.scale.setScalar(s);
    g.current.position.set(-origin.x * s + mapPan.x, 0, -origin.z * s + mapPan.z);
    g.current.visible = app.view !== 'store';
    const lod = s > 60 ? 'hidden' : s > 5 ? 'store' : 'cluster';
    if (lod !== lodRef.current) {
      lodRef.current = lod;
      onLod(lod);
    }
    const tv = app.view !== 'nation' && s > 60;
    if (tv !== twinRef.current) {
      twinRef.current = tv;
      onTwinVisible(tv);
    }
  });
  return <group ref={g}>{children}</group>;
}

/** Pan offset in km-space units (map view only). */
const mapPan = new THREE.Vector3();

function MapCamera({ scaleRef, layoutStop, nodesRef }: { scaleRef: React.MutableRefObject<number>; layoutStop: { camera: THREE.Vector3; target: THREE.Vector3 } | null; nodesRef: React.MutableRefObject<StoreNode[]> }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const st = useRef({
    zoom: minZoom(),
    pos: MAP_CAM.clone(),
    tgt: MAP_TGT.clone(),
    mouse: new THREE.Vector2(),
    fly: null as null | { t: number; s0: number; pos0: THREE.Vector3; tgt0: THREE.Vector3 },
    lastView: 'nation' as string,
  });
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), q: new THREE.Quaternion(), up: new THREE.Vector3(0, 1, 0), right: new THREE.Vector3() }), []);

  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    let last: [number, number] | null = null;
    let start: [number, number] | null = null;
    let dragPx = 0;
    let focusAtDown: string | null = null;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    /** Map km under a screen point (ray to the y = 0 plane, then undo the map group's scale and pan). */
    const kmAt = (cx: number, cy: number) => {
      ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      if (!ray.ray.intersectPlane(floor, hit)) return null;
      const sc = scaleRef.current;
      return { x: (hit.x - mapPan.x) / sc, z: (hit.z - mapPan.z) / sc, wx: hit.x, wz: hit.z };
    };
    /** World point on the floor under a screen point. */
    const worldAt = (cx: number, cy: number, out: THREE.Vector3) => {
      ndc.set((cx / window.innerWidth) * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectPlane(floor, out);
    };
    const w0 = new THREE.Vector3();
    const w1 = new THREE.Vector3();
    /** Move the map by a screen delta so it tracks the hand one to one at any zoom. */
    const panBy = (fromX: number, fromY: number, toX: number, toY: number) => {
      if (!worldAt(fromX, fromY, w0) || !worldAt(toX, toY, w1)) return;
      mapPan.x += w1.x - w0.x;
      mapPan.z += w1.z - w0.z;
    };
    const centreKm = () => {
      const sc = scaleRef.current;
      return { x: (MAP_TGT.x - mapPan.x) / sc, z: (MAP_TGT.z - mapPan.z) / sc };
    };
    const onWheel = (e: WheelEvent) => {
      const app = useApp.getState();
      if (app.view !== 'nation') return;
      // The map owns the gesture: no page zoom on pinch, no rubber-band scroll.
      e.preventDefault();
      const s = st.current;
      const pinch = e.ctrlKey || e.metaKey;
      // A trackpad's two-finger scroll reports wheelDelta as exactly -3x delta; a mouse wheel reports steps of 120.
      const legacy = (e as WheelEvent & { wheelDeltaY?: number; wheelDeltaX?: number });
      const trackpad = !pinch && e.deltaMode === 0 && legacy.wheelDeltaY !== undefined && legacy.wheelDeltaY === -3 * e.deltaY && legacy.wheelDeltaX === -3 * e.deltaX;
      if (trackpad) {
        // Two fingers pan, and the map follows the fingers (the system's natural-scroll setting is already in the deltas).
        panBy(e.clientX, e.clientY, e.clientX - e.deltaX, e.clientY - e.deltaY);
        nav.goal = null;
        nav.snap = null;
        nav.atHome = false;
        return;
      }
      // Pinch or a mouse wheel zooms about the cursor: the point under the pointer stays put.
      const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      s.zoom = THREE.MathUtils.clamp(s.zoom * Math.exp(-dy * (pinch ? 0.012 : 0.0016)), minZoom(), ZOOM_MAX);
      const km = kmAt(e.clientX, e.clientY);
      if (km) zoomAtCursor(km, { x: km.wx, z: km.wz }, s.zoom);
      else {
        const c = centreKm();
        zoomAtCursor(c, { x: MAP_TGT.x, z: MAP_TGT.z }, s.zoom);
      }
    };
    const onDown = (e: PointerEvent) => {
      if (useApp.getState().view !== 'nation') return;
      dragging = true;
      last = [e.clientX, e.clientY];
      start = last;
      dragPx = 0;
      focusAtDown = useApp.getState().mapFocus;
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      nav.dragging = false;
      if (useApp.getState().view !== 'nation' || !start) return;
      if (dragPx > 4) {
        // The map stays where the hand left it.
        const c = centreKm();
        settleAfterDrag(c.x, c.z, st.current.zoom);
      }
    };
    const onClick = (e: MouseEvent) => {
      const app = useApp.getState();
      if (app.view !== 'nation' || dragPx > 4) return;
      if (app.mapFocus !== focusAtDown) return; // a store square took this click (KPI card)
      const km = kmAt(e.clientX, e.clientY);
      if (!km) return;
      const rung = ladderClick(km.x, km.z, st.current.zoom);
      if (rung === 'store') {
        // City level: the nearest store in reach gets its KPI card.
        const s = scaleRef.current;
        let best: { id: string; d: number } | null = null;
        for (const n of useApp.getState().view === 'nation' ? nodesRef.current : []) {
          const p = project(n.store.lng, n.store.lat);
          const d = Math.hypot(p.x - km.x, p.z - km.z);
          if (d < 30 / Math.max(1, s / 12) && (!best || d < best.d)) best = { id: n.store.id, d };
        }
        if (best) app.setMapFocus(best.id);
      }
    };
    const onMove = (e: PointerEvent) => {
      st.current.mouse.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
      if (dragging && last && start && useApp.getState().view === 'nation') {
        panBy(last[0], last[1], e.clientX, e.clientY);
        last = [e.clientX, e.clientY];
        dragPx = Math.hypot(e.clientX - start[0], e.clientY - start[1]);
        if (dragPx > 4) {
          nav.goal = null; // free pan while the hand is down
          nav.dragging = true;
        }
      }
    };
    // Safari reports a trackpad pinch as gesture events rather than ctrl-wheel.
    let pinch0 = 1;
    const onGestureStart = (e: Event) => {
      if (useApp.getState().view !== 'nation') return;
      e.preventDefault();
      pinch0 = st.current.zoom;
    };
    const onGestureChange = (e: Event) => {
      if (useApp.getState().view !== 'nation') return;
      e.preventDefault();
      const g = e as Event & { scale?: number; clientX?: number; clientY?: number };
      st.current.zoom = THREE.MathUtils.clamp(pinch0 * (g.scale ?? 1), minZoom(), ZOOM_MAX);
      const km = kmAt(g.clientX ?? window.innerWidth / 2, g.clientY ?? window.innerHeight / 2);
      if (km) zoomAtCursor(km, { x: km.wx, z: km.wz }, st.current.zoom);
    };
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    el.addEventListener('wheel', onWheel, { passive: false });
    // Keep the whole country in frame when the window changes size.
    const onResize = () => {
      if (useApp.getState().view === 'nation' && nav.atHome) goNational();
    };
    window.addEventListener('resize', onResize);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('click', onClick);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointermove', onMove);
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('click', onClick);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointermove', onMove);
    };
  }, [gl, camera, scaleRef]);

  useFrame((_, dt) => {
    const app = useApp.getState();
    const s = st.current;
    const d = FAST ? 0.5 : Math.min(dt, 0.1);

    if (app.view === 'nation') {
      if (s.lastView !== 'nation') {
        // Returning from a store: reset to the national frame.
        s.zoom = minZoom();
        mapPan.set(0, 0, 0);
        s.pos.copy(MAP_CAM);
        s.tgt.copy(MAP_TGT);
        s.fly = null;
        goNational();
      }
      s.lastView = 'nation';
      // Ease toward the navigation goal (a click on the ladder, a magnetic snap); free otherwise.
      const goal = nav.goal;
      if (goal) s.zoom = THREE.MathUtils.damp(s.zoom, goal.zoom, 5, d);
      scaleRef.current = THREE.MathUtils.damp(scaleRef.current, s.zoom, 5, d);
      if (goal && !nav.dragging) {
        const sc = scaleRef.current;
        mapPan.x = THREE.MathUtils.damp(mapPan.x, MAP_TGT.x - goal.x * sc, 5, d);
        mapPan.z = THREE.MathUtils.damp(mapPan.z, MAP_TGT.z - goal.z * sc, 5, d);
      } else {
        mapPan.x = THREE.MathUtils.damp(mapPan.x, THREE.MathUtils.clamp(mapPan.x, -2400 * s.zoom, 2400 * s.zoom), 6, d);
        mapPan.z = THREE.MathUtils.damp(mapPan.z, THREE.MathUtils.clamp(mapPan.z, -1500 * s.zoom, 1500 * s.zoom), 6, d);
      }
      nav.now = { zoom: scaleRef.current, x: (MAP_TGT.x - mapPan.x) / scaleRef.current, z: (MAP_TGT.z - mapPan.z) / scaleRef.current };
      const level = levelFor(s.zoom);
      if (level !== app.mapLevel) app.setMapLevel(level);
      s.pos.lerp(MAP_CAM, 1 - Math.exp(-d * 4));
      s.tgt.lerp(MAP_TGT, 1 - Math.exp(-d * 4));
    } else if (app.view === 'flyin') {
      if (!s.fly) {
        // Shift the frame so the map doesn't jump when the origin moves to the store.
        const store = storeById(app.storeId!)!;
        const o = project(store.lng, store.lat);
        const shift = tmp.a.set(-o.x * scaleRef.current, 0, -o.z * scaleRef.current).sub(tmp.b.set(mapPan.x, 0, mapPan.z));
        // the map group moves by `shift`; move the camera with it so nothing visibly jumps
        s.pos.add(shift);
        s.tgt.add(shift);
        mapPan.set(0, 0, 0);
        s.fly = { t: 0, s0: scaleRef.current, pos0: s.pos.clone(), tgt0: s.tgt.clone() };
      }
      s.lastView = 'flyin';
      const f = s.fly;
      f.t = Math.min(1, f.t + d / FLY_SECONDS);
      const e1 = easeInOut(f.t);
      scaleRef.current = Math.exp(THREE.MathUtils.lerp(Math.log(f.s0), Math.log(1000), e1));
      if (layoutStop) {
        const e2 = easeInOut(THREE.MathUtils.clamp((f.t - 0.25) / 0.75, 0, 1));
        s.pos.lerpVectors(f.pos0, layoutStop.camera, e2);
        s.tgt.lerpVectors(f.tgt0, layoutStop.target, e2);
      }
      if (f.t >= 1) {
        useApp.getState().arrive();
        s.fly = null;
      }
    }

    // parallax
    const deg = (app.view === 'nation' ? 1.2 : STYLE.parallaxDeg) * (Math.PI / 180);
    tmp.a.subVectors(s.pos, s.tgt);
    tmp.right.crossVectors(tmp.a, tmp.up).normalize();
    tmp.q.setFromAxisAngle(tmp.up, -s.mouse.x * deg);
    tmp.a.applyQuaternion(tmp.q);
    tmp.q.setFromAxisAngle(tmp.right, -s.mouse.y * deg * 0.6);
    tmp.a.applyQuaternion(tmp.q);
    camera.position.copy(s.tgt).add(tmp.a);
    camera.lookAt(s.tgt);
  });
  return null;
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

