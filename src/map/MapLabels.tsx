import { useMemo, useRef } from 'react';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { STYLE } from '../style/tokens';

/**
 * One label layer for the whole map. Every frame: project anchors to
 * screen, then a greedy priority pass hides any label whose box would
 * overlap a higher-priority one. Labels are positioned below their anchor
 * with a short hairline leader; the label's own text never overlaps a
 * marker because markers reserve a small box too.
 */

export interface MapLabel {
  id: string;
  /** Map-local position (km space). */
  position: THREE.Vector3;
  title: string;
  detail?: string;
  /** Higher wins collisions. */
  priority: number;
  kind: 'store' | 'cluster' | 'dc' | 'event' | 'lane' | 'weather';
  accent?: boolean;
  /** Reserved marker radius in px (kept clear of other labels). */
  markerPx?: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlaps = (a: Rect, b: Rect, pad = 4) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;

const CHAR_W = 6.9; // approx px per char at 12.5px
const estimateWidth = (l: MapLabel) => Math.max(l.title.length * CHAR_W, (l.detail?.length ?? 0) * 5.9) + 12;
const estimateHeight = (l: MapLabel) => (l.detail ? 36 : 20);

export function MapLabels({ labels, groupRef }: { labels: MapLabel[]; groupRef: React.RefObject<THREE.Object3D | null> }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const els = useRef<Map<string, HTMLDivElement>>(new Map());

  const sorted = useMemo(() => [...labels].sort((a, b) => b.priority - a.priority), [labels]);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const g = groupRef.current;
    if (!g) return;
    const kept: Rect[] = [];
    for (const l of sorted) {
      const el = els.current.get(l.id);
      if (!el) continue;
      v.copy(l.position);
      g.localToWorld(v);
      v.project(camera);
      const behind = v.z > 1;
      const sx = ((v.x + 1) / 2) * size.width;
      const sy = ((1 - v.y) / 2) * size.height;
      const w = estimateWidth(l);
      const h = estimateHeight(l);
      const m = l.markerPx ?? 6;
      // marker box (reserved) + label box below it
      const markerRect: Rect = { x: sx - m, y: sy - m, w: m * 2, h: m * 2 };
      const rect: Rect = { x: sx - w / 2, y: sy + m + 6, w, h };
      const offscreen = behind || sx < -50 || sy < -50 || sx > size.width + 50 || sy > size.height + 50;
      const hit = offscreen || kept.some((k) => overlaps(k, rect));
      if (hit) {
        el.style.opacity = '0';
        continue;
      }
      kept.push(rect, markerRect);
      el.style.opacity = '1';
      el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy + m + 6)}px) translateX(-50%)`;
    }
  });

  // drei Html gives us a DOM portal inside the R3F tree; pin its wrapper at the origin and
  // lay the labels out ourselves in a fixed full-screen layer.
  return (
    <Html calculatePosition={() => [0, 0]} zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: 0, height: 0, pointerEvents: 'none', overflow: 'visible' }}>
      {sorted.map((l) => (
        <div
          key={l.id}
          ref={(el) => {
            if (el) els.current.set(l.id, el);
            else els.current.delete(l.id);
          }}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            opacity: 0,
            transition: 'opacity 240ms ease',
            whiteSpace: 'nowrap',
            textAlign: 'center',
            fontFamily: STYLE.font,
            willChange: 'transform, opacity',
          }}
        >
          <div style={{ width: 1, height: 6, background: STYLE.lineStructure, margin: '-6px auto 2px' }} />
          <div style={{ display: 'inline-block', background: 'rgba(252,252,252,0.9)', padding: '1px 6px 2px', borderRadius: 6 }}>
            <div style={{ fontSize: 12.5, fontWeight: l.kind === 'store' || l.kind === 'cluster' || l.accent ? 600 : 400, color: l.kind === 'store' || l.kind === 'cluster' || l.accent ? STYLE.text : STYLE.textMuted, lineHeight: 1.3 }}>{l.title}</div>
            {l.detail && (
              <div className="tnum" style={{ fontSize: 11.5, color: STYLE.textMuted, lineHeight: 1.3 }}>
                {l.detail}
              </div>
            )}
          </div>
        </div>
      ))}
      </div>
    </Html>
  );
}
