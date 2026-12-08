import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { STYLE, ACCENT } from '../style/tokens';
import type { StoreNode } from '../data/rollup';
import { project } from './projection';

/**
 * The 5,112-store heat field: one instanced draw call of small flat
 * squares. Each square is tinted from near-background (calm) to the full
 * accent (attention) — the single-color rule, expressed as tint. Size is
 * held constant in screen pixels by a uniform, so zooming never costs a
 * matrix update. Picking is done in screen space (nearest centre).
 */

const vert = `
  attribute vec3 iCenter;
  attribute float iTint;
  attribute float iShow;
  uniform float uSize;
  varying float vTint;
  varying float vShow;
  void main() {
    vTint = iTint;
    vShow = iShow;
    vec3 p = iCenter + vec3(position.x, 0.0, -position.y) * uSize;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;
const frag = `
  precision highp float;
  uniform vec3 uColor;
  uniform vec3 uBg;
  varying float vTint;
  varying float vShow;
  void main() {
    if (vShow < 0.5) discard;
    gl_FragColor = vec4(mix(uBg, uColor, vTint), 1.0);
  }
`;

export interface StoreFieldProps {
  nodes: StoreNode[];
  /** Visible filter (channel / sample). */
  visible: (n: StoreNode) => boolean;
  /** Spotlight: nodes outside are dimmed. */
  spotlight: (n: StoreNode) => boolean;
  scaleRef: React.MutableRefObject<number>;
  lod: 'cluster' | 'store' | 'hidden';
  onPick: (n: StoreNode | null) => void;
  /** Double-click: open the store's twin. */
  onOpen: (n: StoreNode | null) => void;
  onHover: (n: StoreNode | null) => void;
}

export function StoreField({ nodes, visible, spotlight, scaleRef, lod, onPick, onOpen, onHover }: StoreFieldProps) {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(ACCENT) }, uBg: { value: new THREE.Color(STYLE.bg) }, uSize: { value: 8 } },
        vertexShader: vert,
        fragmentShader: frag,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: true,
      }),
    [],
  );
  const geometry = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(1, 1);
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }, []);

  // Static centres (positions never change); tint/show update with nodes.
  const centers = useMemo(() => {
    const arr = new Float32Array(nodes.length * 3);
    nodes.forEach((n, i) => {
      const p = project(n.store.lng, n.store.lat, 0.4);
      arr.set([p.x, p.y, p.z], i * 3);
    });
    return arr;
  }, [nodes]);

  useEffect(() => {
    const tint = new Float32Array(nodes.length);
    const show = new Float32Array(nodes.length);
    nodes.forEach((n, i) => {
      const spot = spotlight(n);
      // Calm stores sit at a 22% tint so the estate reads as a field; urgency pulls toward full accent.
      tint[i] = (spot ? 0.22 + n.urgency * 0.78 : 0.07) * (n.store.drillable ? 0 : 1);
      show[i] = visible(n) && !n.store.drillable ? 1 : 0;
    });
    geometry.setAttribute('iCenter', new THREE.InstancedBufferAttribute(centers, 3));
    geometry.setAttribute('iTint', new THREE.InstancedBufferAttribute(tint, 1));
    geometry.setAttribute('iShow', new THREE.InstancedBufferAttribute(show, 1));
    geometry.instanceCount = nodes.length;
  }, [nodes, centers, geometry, visible, spotlight]);

  useFrame(() => {
    const s = scaleRef.current;
    // ~3 px squares nationally, ~7 px once zoomed to a region.
    material.uniforms.uSize.value = (lod === 'store' ? 22 : 9.5) / s;
  });

  usePicking(nodes, visible, onPick, onOpen, onHover, scaleRef);

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={4} />;
}

/** Screen-space nearest-centre picking over the field. */
function usePicking(nodes: StoreNode[], visible: (n: StoreNode) => boolean, onPick: (n: StoreNode | null) => void, onOpen: (n: StoreNode | null) => void, onHover: (n: StoreNode | null) => void, scaleRef: React.MutableRefObject<number>) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const last = useRef<StoreNode | null>(null);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const el = gl.domElement;
    const group = () => scene.getObjectByName('map-root');
    const nearest = (cx: number, cy: number, maxPx: number) => {
      const g = group();
      // Squares are pickable at city level; above that a click is a rung on the ladder (national › region › state › city).
      if (!g || scaleRef.current < 12) return null;
      const w = el.clientWidth;
      const h = el.clientHeight;
      let best: StoreNode | null = null;
      let bestD = maxPx * maxPx;
      for (const n of nodes) {
        if (n.store.drillable || !visible(n)) continue;
        tmp.copy(project(n.store.lng, n.store.lat, 0.4));
        g.localToWorld(tmp);
        tmp.project(camera);
        if (tmp.z > 1) continue;
        const sx = ((tmp.x + 1) / 2) * w;
        const sy = ((1 - tmp.y) / 2) * h;
        const d = (sx - cx) ** 2 + (sy - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
      return best;
    };
    let t = 0;
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - t < 60) return;
      t = now;
      const n = nearest(e.clientX, e.clientY, 9);
      if (n !== last.current) {
        last.current = n;
        onHover(n);
        el.style.cursor = n ? 'pointer' : '';
      }
    };
    const onClick = (e: MouseEvent) => {
      const n = nearest(e.clientX, e.clientY, 10);
      if (n) onPick(n);
    };
    const onDbl = (e: MouseEvent) => {
      const n = nearest(e.clientX, e.clientY, 10);
      if (n) onOpen(n);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('click', onClick);
    el.addEventListener('dblclick', onDbl);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('click', onClick);
      el.removeEventListener('dblclick', onDbl);
    };
  }, [nodes, visible, onPick, onOpen, onHover, camera, gl, scene, tmp, scaleRef]);
}
