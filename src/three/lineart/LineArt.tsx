import { useMemo, useEffect } from 'react';
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { useThree } from '@react-three/fiber';
import { hairline, silhouette, resize } from './registry';
import { sharedMaterials } from './materials';

export interface LineArtProps {
  geometry: THREE.BufferGeometry;
  /** Material group — usually the zone id. */
  group?: string;
  level?: 'structure' | 'emphasis';
  /** Edge crease threshold in degrees. Low for curved props, high for boxes. */
  threshold?: number;
  /** Add a view-dependent silhouette contour (curved props). */
  silhouette?: boolean;
  /** White occlusion fill. Off for pure guide lines. */
  fill?: boolean;
  dashed?: boolean;
  /** Shaded colour the vision-system capture renders this fill with (see twin/VisionCapture). */
  tint?: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  renderOrder?: number;
}

const edgeCache = new WeakMap<THREE.BufferGeometry, Map<number, LineSegmentsGeometry>>();

export function edgesFor(geometry: THREE.BufferGeometry, threshold: number) {
  let byT = edgeCache.get(geometry);
  if (!byT) {
    byT = new Map();
    edgeCache.set(geometry, byT);
  }
  let g = byT.get(threshold);
  if (!g) {
    const e = new THREE.EdgesGeometry(geometry, threshold);
    g = new LineSegmentsGeometry().fromEdgesGeometry(e);
    byT.set(threshold, g);
  }
  return g;
}

/**
 * A mesh drawn as hairline edges over a background-white fill so it
 * occludes what's behind it — the cutaway-section look.
 */
export function LineArt({
  geometry,
  group = 'shell',
  level = 'structure',
  threshold = 30,
  silhouette: sil = false,
  fill = true,
  dashed = false,
  tint,
  position,
  rotation,
  scale,
  renderOrder = 0,
}: LineArtProps) {
  const lines = useMemo(() => {
    const seg = new LineSegments2(edgesFor(geometry, threshold), hairline(group, level, { dashed }));
    seg.computeLineDistances();
    seg.renderOrder = renderOrder + 1;
    return seg;
  }, [geometry, threshold, group, level, dashed, renderOrder]);

  return (
    <group position={position} rotation={rotation} scale={scale}>
      {fill && <mesh geometry={geometry} material={sharedMaterials.fill} renderOrder={renderOrder} userData={{ tint }} />}
      {sil && <mesh geometry={geometry} material={silhouette(group, level)} renderOrder={renderOrder + 1} />}
      <primitive object={lines} />
    </group>
  );
}

/** Keeps every screen-space material in sync with the canvas size. */
export function LineArtResolution() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  useEffect(() => {
    resize(size.width * dpr, size.height * dpr);
  }, [size, dpr]);
  return null;
}

/** Polyline helper for guide paths (dolly path debug, storm track, DC lanes). */
export function Polyline({
  points,
  group = 'overlay',
  level = 'structure',
  dashed = false,
  color,
  closed = false,
}: {
  points: THREE.Vector3[];
  group?: string;
  level?: 'structure' | 'emphasis';
  dashed?: boolean;
  color?: string;
  closed?: boolean;
}) {
  const obj = useMemo(() => {
    const pts = closed ? [...points, points[0]] : points;
    const arr: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) arr.push(...pts[i].toArray(), ...pts[i + 1].toArray());
    const g = new LineSegmentsGeometry().setPositions(arr);
    const seg = new LineSegments2(g, hairline(group, level, { dashed, color }));
    seg.computeLineDistances();
    return seg;
  }, [points, group, level, dashed, color, closed]);
  return <primitive object={obj} />;
}
