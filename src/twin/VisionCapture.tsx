import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import type { StoreLayout } from './layout';
import { useApp } from '../state/store';
import { storeById } from '../data/stores';
import { storeSnapshot } from '../data/metrics';
import { sharedMaterials } from '../three/lineart/materials';
import { cameraFor, detectionPoints } from '../vision/cameras';
import { nextRequest, useVision, type Detection, type Frame, type FrameRequest } from '../vision/frames';
import { noise1 } from '../data/rng';

/**
 * Renders the store's vision-system frames from the twin itself.
 *
 * The twin is line-art; a camera is not. For each requested frame the same
 * geometry is drawn once more, off-screen, from the camera that covers the
 * case, bay, queue or floor spot in question — shaded, lit like a store,
 * with sensor grain, a vignette and the camera's own stamp — then the
 * line-art materials are put back. Nothing is modelled twice: the shelf the
 * detector boxes is the shelf the layout placed.
 */

const W = 640;
const H = 360;
const MAX_PER_FRAME = 2;

const shadedCache = new Map<string, THREE.MeshStandardMaterial>();
function shaded(tint: string) {
  let m = shadedCache.get(tint);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(tint), roughness: 0.82, metalness: 0.02 });
    if (tint === '#1f2833') {
      m.emissive = new THREE.Color('#1e3a52');
      m.emissiveIntensity = 0.6;
    }
    shadedCache.set(tint, m);
  }
  return m;
}

function stampFor(hour: number, live: boolean) {
  const now = new Date();
  const day = now.toLocaleDateString('en-US', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase().replace(/,/g, '');
  const hh = Math.floor(hour);
  const mm = live ? Math.floor((hour - hh) * 60) : 0;
  const ss = live ? now.getSeconds() : 0;
  return `${day} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export function VisionCapture({ layout }: { layout: StoreLayout }) {
  const { gl, scene } = useThree();
  const target = useMemo(() => {
    const t = new THREE.WebGLRenderTarget(W, H, { samples: 4, depthBuffer: true });
    t.texture.colorSpace = THREE.SRGBColorSpace; // so the off-screen frame gets the same output transform as the screen
    return t;
  }, []);
  const cam = useMemo(() => new THREE.PerspectiveCamera(60, W / H, 0.2, 200), []);
  const lights = useRef<THREE.Group>(null);
  const pixels = useMemo(() => new Uint8Array(W * H * 4), []);
  const work = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    return { c, out };
  }, []);

  useEffect(() => () => target.dispose(), [target]);

  useFrame(() => {
    for (let n = 0; n < MAX_PER_FRAME; n++) {
      const req = nextRequest();
      if (!req) return;
      const f = render(req);
      if (f) useVision.getState().put(f);
    }
  });

  function render(req: FrameRequest): Frame | null {
    const store = storeById(req.storeId);
    const spec = store ? cameraFor(layout, store, req.zoneId, req.index) : null;
    if (!store || !spec || !lights.current) return null;
    const app = useApp.getState();

    cam.fov = spec.fov;
    cam.position.copy(spec.position);
    cam.lookAt(spec.target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    // Swap to the shaded look: fills take their tint, everything that is not a fill (hairlines,
    // silhouettes, beacons, rings, labels' anchors) goes dark for the duration of one render.
    const hidden: THREE.Object3D[] = [];
    const swapped: THREE.Mesh[] = [];
    const isLine = (o: THREE.Object3D) => (o as THREE.Line).isLine || (o as unknown as { isLine2?: boolean; isLineSegments2?: boolean }).isLine2 || (o as unknown as { isLineSegments2?: boolean }).isLineSegments2;
    scene.traverse((o) => {
      if (o === lights.current || o.parent === lights.current) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.material === sharedMaterials.fill) {
        mesh.material = shaded((mesh.userData.tint as string) ?? '#e8e6e2');
        swapped.push(mesh);
      } else if ((mesh.isMesh || isLine(o) || (o as THREE.Points).isPoints) && o.visible) {
        o.visible = false;
        hidden.push(o);
      }
    });
    lights.current.visible = true;

    const prevTarget = gl.getRenderTarget();
    const prevClear = gl.getClearColor(new THREE.Color());
    const prevAlpha = gl.getClearAlpha();
    gl.setRenderTarget(target);
    gl.setClearColor('#cfcdc9', 1);
    gl.clear();
    gl.render(scene, cam);
    gl.readRenderTargetPixels(target, 0, 0, W, H, pixels);
    gl.setRenderTarget(prevTarget);
    gl.setClearColor(prevClear, prevAlpha);

    lights.current.visible = false;
    for (const m of swapped) m.material = sharedMaterials.fill;
    for (const o of hidden) o.visible = true;

    const stamp = stampFor(req.hour, req.live);
    const url = develop(work.c, work.out, pixels, { camera: spec.id, preset: spec.preset, zone: spec.zoneShort, stamp, store: `${store.name.toUpperCase()} · #${store.number}`, live: req.live, hour: req.hour });

    // Detector boxes: what the model sees at this camera, projected through the same lens.
    const detections: Detection[] = [];
    const v = new THREE.Vector3();
    const focal = H / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const snaps = storeSnapshot({ store, hour: req.hour, scenarios: app.scenarios, tick: req.live ? Math.floor(app.tick / 3) : undefined });
    for (const dp of detectionPoints(layout, store, req.zoneId, req.index, snaps, req.hour, app.scenarios, req.live ? app.tick : 0)) {
      const dist = dp.position.distanceTo(cam.position);
      v.copy(dp.position).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 1.15 || Math.abs(v.y) > 1.15) continue;
      const halfW = (dp.radius / dist) * focal;
      const halfH = halfW * dp.aspect;
      const cx = ((v.x + 1) / 2) * W;
      const cy = ((1 - v.y) / 2) * H;
      const n = noise1(`${store.id}:det:${dp.id}`);
      detections.push({ id: dp.id, label: dp.label, detail: dp.detail, tone: dp.tone, x: (cx - halfW) / W, y: (cy - halfH) / H, w: (halfW * 2) / W, h: (halfH * 2) / H, confidence: 0.84 + (n + 1) * 0.07 });
    }

    return { key: req.key, kind: req.live ? 'live' : 'index', url, camera: spec.id, preset: spec.preset, zoneShort: spec.zoneShort, hour: req.hour, stamp, live: req.live, detections, renderedAt: Date.now() };
  }

  return (
    <group ref={lights} visible={false}>
      <hemisphereLight args={['#ffffff', '#b3aea6', 0.95]} />
      <directionalLight position={[6, 9, 5]} intensity={1.15} color="#fff3e2" />
      <directionalLight position={[-7, 6, -4]} intensity={0.5} color="#dfe7f5" />
    </group>
  );
}

/** Sensor look: flip, grain, vignette, slight lift, camera stamp. Returns a JPEG data URL. */
function develop(c: HTMLCanvasElement, out: HTMLCanvasElement, px: Uint8Array, meta: { camera: string; preset: string; zone: string; stamp: string; store: string; live: boolean; hour: number }) {
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  // GL rows are bottom-up; flip while copying, and add sensor grain.
  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W * 4;
    const dst = y * W * 4;
    for (let x = 0; x < W * 4; x += 4) {
      const g = (Math.random() - 0.5) * 14;
      d[dst + x] = px[src + x] + g;
      d[dst + x + 1] = px[src + x + 1] + g;
      d[dst + x + 2] = px[src + x + 2] + g * 0.9;
      d[dst + x + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const o = out.getContext('2d')!;
  o.clearRect(0, 0, W, H);
  o.filter = 'saturate(0.86) contrast(1.04) brightness(0.98)';
  o.drawImage(c, 0, 0);
  o.filter = 'none';
  // vignette
  const vg = o.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.42)');
  o.fillStyle = vg;
  o.fillRect(0, 0, W, H);
  // stamp
  o.font = '600 12px ui-monospace, SFMono-Regular, Menlo, monospace';
  o.textBaseline = 'top';
  const text = (s: string, x: number, y: number, align: CanvasTextAlign = 'left') => {
    o.textAlign = align;
    o.fillStyle = 'rgba(0,0,0,0.55)';
    o.fillText(s, x + 1, y + 1);
    o.fillStyle = 'rgba(255,255,255,0.92)';
    o.fillText(s, x, y);
  };
  text(`${meta.camera} · ${meta.zone} · PRESET ${meta.preset}`, 12, 10);
  text(meta.stamp, W - 12, 10, 'right');
  text(meta.store, 12, H - 24);
  if (meta.live) {
    o.fillStyle = '#ff3b30';
    o.beginPath();
    o.arc(W - 46, H - 17, 4, 0, Math.PI * 2);
    o.fill();
    text('LIVE', W - 12, H - 24, 'right');
  } else text(`INDEX ${String(Math.floor(meta.hour)).padStart(2, '0')}:00`, W - 12, H - 24, 'right');
  return out.toDataURL('image/jpeg', 0.74);
}
