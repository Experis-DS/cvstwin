import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { StoreLayout } from './layout';
import { useApp } from '../state/store';
import { STYLE } from '../style/tokens';

/**
 * Camera behaviour for the store twin.
 *  - path:  scroll maps to progress along a CatmullRom dolly path (damped)
 *  - zone:  eases to a zone frame along a raised spline
 *  - orbit: constrained free orbit
 * Cursor parallax (±2.5°) is layered on top in every mode but orbit.
 */
const FAST = typeof location !== 'undefined' && new URLSearchParams(location.search).has('fast');

export function CameraRig({ layout, flyFrom }: { layout: StoreLayout; flyFrom?: { position: THREE.Vector3; target: THREE.Vector3 } | null }) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const orbit = useRef<OrbitControlsImpl>(null);

  const curves = useMemo(() => {
    const cam = new THREE.CatmullRomCurve3(layout.stops.map((s) => s.camera), false, 'centripetal', 0.3);
    const tgt = new THREE.CatmullRomCurve3(layout.stops.map((s) => s.target), false, 'centripetal', 0.3);
    return { cam, tgt };
  }, [layout]);

  const state = useRef({
    progress: 0,
    pos: layout.stops[0].camera.clone(),
    tgt: layout.stops[0].target.clone(),
    mouse: new THREE.Vector2(),
    zoneSpline: null as THREE.CatmullRomCurve3 | null,
    zoneT: 0,
    zoneFrom: new THREE.Vector3(),
    zoneTgtFrom: new THREE.Vector3(),
    lastZone: null as string | null,
    zoneFrame: null as null | { camera: THREE.Vector3; target: THREE.Vector3 },
    strafe: 0.26,
    flyT: 0,
    flying: false,
    wasOrbit: false,
    // User adjustments layered on the path / zone frame: drag to look around,
    // right-drag (or shift-drag) to pan, ctrl/⌘-wheel or pinch to zoom. R resets.
    yaw: 0,
    pitch: 0,
    zoom: 1,
    pan: new THREE.Vector3(),
    drag: null as null | { x: number; y: number; button: number; shift: boolean },
  });

  const tmpPos = useMemo(() => new THREE.Vector3(), []);
  const tmpTgt = useMemo(() => new THREE.Vector3(), []);
  const offset = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const right = useMemo(() => new THREE.Vector3(), []);

  // Fly-in from Texas: start where the map camera left us and settle on stop 0.
  useEffect(() => {
    if (flyFrom) {
      const s = state.current;
      s.pos.copy(flyFrom.position);
      s.tgt.copy(flyFrom.target);
      s.flying = true;
      s.flyT = 0;
      s.progress = 0;
    }
  }, [flyFrom]);

  // Scroll → path progress. Touch drag too.
  useEffect(() => {
    const el = gl.domElement;
    const onWheel = (e: WheelEvent) => {
      const st = useApp.getState();
      if (st.view !== 'store' || st.cameraMode === 'orbit') return;
      if (e.ctrlKey || e.metaKey) {
        // pinch / ctrl-wheel = dolly in and out on the current frame
        e.preventDefault();
        state.current.zoom = THREE.MathUtils.clamp(state.current.zoom * Math.exp(e.deltaY * 0.004), 0.3, 2.6);
        return;
      }
      e.preventDefault();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.5) {
        // A sideways two-finger swipe turns the store, following the fingers.
        const sgn = st.mouseMode === 'fly' ? -1 : 1;
        state.current.yaw += e.deltaX * 0.0025 * sgn;
        return;
      }
      if (st.zoneId) st.focusZone(null);
      st.nudgePath(e.deltaY * 0.00045);
    };
    const onDown = (e: PointerEvent) => {
      const st = useApp.getState();
      if (st.view !== 'store' || st.cameraMode === 'orbit' || e.pointerType === 'touch') return;
      if (e.button === 1) e.preventDefault(); // middle button: no autoscroll cursor
      state.current.drag = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey };
    };
    const onAux = (e: MouseEvent) => e.preventDefault();
    const onUp = () => (state.current.drag = null);
    const onDrag = (e: PointerEvent) => {
      const s = state.current;
      if (!s.drag) return;
      const dx = e.clientX - s.drag.x;
      const dy = e.clientY - s.drag.y;
      s.drag.x = e.clientX;
      s.drag.y = e.clientY;
      // Two conventions:
      //  grab — natural: you move the scene, and it follows the cursor (default).
      //  fly  — inverted: you move the camera, so the scene slides the other way (`?mouse=fly`).
      const sgn = useApp.getState().mouseMode === 'fly' ? -1 : 1;
      if (s.drag.button === 1 || s.drag.button === 2 || s.drag.shift) {
        // Pan: middle-drag (or right-drag / shift-drag).
        const dist = s.pos.distanceTo(s.tgt) * s.zoom;
        const k = dist * 0.0012 * sgn;
        offset.subVectors(s.pos, s.tgt);
        // `right` here is the camera's screen-left (offset × up).
        right.crossVectors(offset, up).normalize();
        const upv = new THREE.Vector3().crossVectors(right, offset).normalize();
        s.pan.addScaledVector(right, dx * k).addScaledVector(upv, dy * k);
      } else {
        // Turn around the frame's target.
        s.yaw -= dx * 0.005 * sgn;
        s.pitch = THREE.MathUtils.clamp(s.pitch + dy * 0.004 * sgn, -0.6, 0.9);
      }
    };
    const onContext = (e: Event) => e.preventDefault();
    const onReset = () => {
      const s = state.current;
      s.yaw = 0;
      s.pitch = 0;
      s.zoom = 1;
      s.pan.set(0, 0, 0);
    };
    let touchY: number | null = null;
    const onTouchStart = (e: TouchEvent) => (touchY = e.touches[0]?.clientY ?? null);
    const onTouchMove = (e: TouchEvent) => {
      if (touchY === null || e.touches.length !== 1) return;
      const dy = touchY - e.touches[0].clientY;
      touchY = e.touches[0].clientY;
      const st = useApp.getState();
      if (st.cameraMode !== 'orbit') st.nudgePath(dy * 0.0012);
    };
    const onMove = (e: PointerEvent) => {
      state.current.mouse.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('auxclick', onAux);
    el.addEventListener('contextmenu', onContext);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointermove', onDrag);
    window.addEventListener('twin:reset-camera', onReset);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('auxclick', onAux);
      el.removeEventListener('contextmenu', onContext);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointermove', onDrag);
      window.removeEventListener('twin:reset-camera', onReset);
    };
  }, [gl, offset, right, up]);


  useFrame((_, dt) => {
    const app = useApp.getState();
    const s = state.current;
    // `?fast` lets headless screenshots and tests settle in a frame or two.
    const d = FAST ? 0.5 : Math.min(dt, 0.1);

    if (app.cameraMode === 'orbit') {
      if (orbit.current) {
        if (!s.wasOrbit) {
          // Enter orbit exactly where the camera is — no jump.
          orbit.current.target.copy(s.tgt);
          camera.position.copy(s.pos);
          orbit.current.update();
        }
        orbit.current.enabled = true;
        s.tgt.copy(orbit.current.target);
      }
      s.wasOrbit = true;
      s.pos.copy(camera.position);
      return;
    }
    s.wasOrbit = false;
    if (orbit.current) orbit.current.enabled = false;

    if (app.cameraMode === 'zone' && app.zoneId) {
      const fp = app.focusPoint;
      const frameKey = fp ? `${app.zoneId}|${fp.map((v) => v.toFixed(1)).join(',')}` : app.zoneId;
      if (s.lastZone !== frameKey) {
        // Resolve the frame once per key: a double-clicked point frames from the side the camera is on *now*.
        s.zoneFrame = fp ? frameFromPoint(fp, s.pos) : layout.zoneFrames[app.zoneId] ?? null;
        if (fp) {
          // A lean-in lands on the spot itself: drop any pan / turn the user had layered on.
          s.pan.set(0, 0, 0);
          s.yaw = 0;
          s.pitch = 0;
        }
      }
      const frame = s.zoneFrame;
      if (frame) {
        if (s.lastZone !== frameKey) {
          // Build a raised spline from the current position to the frame.
          s.lastZone = frameKey;
          s.zoneFrom.copy(s.pos);
          s.zoneTgtFrom.copy(s.tgt);
          const mid = s.pos.clone().lerp(frame.camera, 0.5);
          mid.y = Math.max(mid.y, s.pos.y, frame.camera.y) + s.pos.distanceTo(frame.camera) * 0.12;
          s.zoneSpline = new THREE.CatmullRomCurve3([s.pos.clone(), mid, frame.camera.clone()], false, 'centripetal');
          s.zoneT = 0;
        }
        s.zoneT = Math.min(1, s.zoneT + d / 1.6);
        const e = easeInOut(s.zoneT);
        s.zoneSpline!.getPoint(e, tmpPos);
        tmpTgt.lerpVectors(s.zoneTgtFrom, frame.target, e);
        // Keep the subject left of centre so the drawer on the right never covers it —
        // further left while a chart lens is open beside the twin.
        s.strafe = THREE.MathUtils.damp(s.strafe, app.lens ? 0.62 : 0.26, 4, d);
        offset.subVectors(tmpPos, tmpTgt);
        right.crossVectors(offset, up).normalize().multiplyScalar(offset.length() * s.strafe * e);
        tmpPos.add(right);
        tmpTgt.add(right);
        s.pos.copy(tmpPos);
        s.tgt.copy(tmpTgt);
      }
    } else {
      s.lastZone = null;
      s.zoneSpline = null;
      if (s.flying) {
        s.flyT = Math.min(1, s.flyT + d / 2.4);
        const e = easeInOut(s.flyT);
        curves.cam.getPoint(0, tmpPos);
        curves.tgt.getPoint(0, tmpTgt);
        s.pos.lerp(tmpPos, Math.min(1, e * 0.08 + d * 1.5));
        s.tgt.lerp(tmpTgt, Math.min(1, e * 0.08 + d * 1.5));
        if (s.flyT >= 1) s.flying = false;
      } else {
        // damped path progress
        s.progress = THREE.MathUtils.damp(s.progress, app.pathTarget, 3.2, d);
        curves.cam.getPoint(s.progress, tmpPos);
        curves.tgt.getPoint(s.progress, tmpTgt);
        s.pos.lerp(tmpPos, 1 - Math.exp(-d * 6));
        s.tgt.lerp(tmpTgt, 1 - Math.exp(-d * 6));
        // nearest named stop
        const n = layout.stops.length;
        const idx = Math.round(s.progress * (n - 1));
        const stopId = layout.stops[idx].id;
        if (stopId !== app.currentStop) app.setStop(stopId);
      }
    }

    // User look-around / zoom / pan on top of the frame, then cursor parallax.
    const deg = STYLE.parallaxDeg * (Math.PI / 180);
    offset.subVectors(s.pos, s.tgt).multiplyScalar(s.zoom);
    q.setFromAxisAngle(up, s.yaw - s.mouse.x * deg);
    offset.applyQuaternion(q);
    right.crossVectors(offset, up).normalize();
    q.setFromAxisAngle(right, s.pitch - s.mouse.y * deg * 0.6);
    offset.applyQuaternion(q);
    tmpTgt.copy(s.tgt).add(s.pan);
    camera.position.copy(tmpTgt).add(offset);
    // never go under the floor
    if (camera.position.y < 0.8) camera.position.y = 0.8;
    camera.lookAt(tmpTgt);
    (window as unknown as { __cam: unknown }).__cam = { pos: camera.position.toArray(), tgt: tmpTgt.toArray(), zoneT: s.zoneT };
  });

  return (
    <OrbitControls
      ref={orbit}
      enabled={false}
      enableDamping
      dampingFactor={0.08}
      maxPolarAngle={Math.PI / 2 - 0.08}
      minDistance={6}
      maxDistance={220}
      target={layout.stops[0].target}
    />
  );
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Frame for a double-clicked point: look at it from the side the camera is
 * already on, closer and a little higher, so the move reads as "lean in".
 */
function frameFromPoint(p: [number, number, number], from: THREE.Vector3) {
  const target = new THREE.Vector3(p[0], THREE.MathUtils.clamp(p[1], 0.6, 2.2), p[2]);
  const dir = new THREE.Vector3(from.x - target.x, 0, from.z - target.z);
  if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
  dir.normalize();
  // Swing 20° so the area is seen at three-quarter rather than head-on.
  dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.35);
  const camera = target.clone().addScaledVector(dir, 7.5);
  camera.y = Math.min(3.9, target.y + 2.6);
  // The rig strafes every zone frame 0.26·distance to camera-left (authored zone frames
  // expect it). Pre-strafe the other way so the clicked spot lands left of centre, clear of the drawer.
  const forward = new THREE.Vector3().subVectors(target, camera).setY(0).normalize();
  const camRight = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const strafe = camRight.multiplyScalar(7.5 * (0.26 + 0.15));
  target.add(strafe);
  camera.add(strafe);
  return { camera, target };
}
