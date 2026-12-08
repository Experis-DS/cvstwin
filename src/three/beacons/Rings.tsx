import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { STYLE, ACCENT } from '../../style/tokens';

/**
 * Signal rings. Instanced camera-facing quads; each instance carries an
 * urgency (0 calm → 1 alert) that drives ring count and cadence.
 * Rings are depth-tested so store geometry occludes them cleanly.
 */

const vert = `
  attribute vec3 iCenter;
  attribute float iUrgency;
  attribute float iScale;
  attribute float iPhase;
  varying vec2 vUv;
  varying float vUrgency;
  varying float vPhase;
  void main() {
    vUv = uv * 2.0 - 1.0;
    vUrgency = iUrgency;
    vPhase = iPhase;
    vec4 c = modelViewMatrix * vec4(iCenter, 1.0);
    c.xy += position.xy * iScale;
    gl_Position = projectionMatrix * c;
  }
`;

const frag = `
  precision highp float;
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpMin, uOpMax, uPeriodCalm, uPeriodAlert;
  varying vec2 vUv;
  varying float vUrgency;
  varying float vPhase;
  void main() {
    float d = length(vUv);
    if (d > 1.0) discard;
    float period = mix(uPeriodCalm, uPeriodAlert, vUrgency);
    float count = 1.0 + floor(vUrgency * 2.001);
    float aa = fwidth(d) * 1.4;
    float acc = 0.0;
    for (int i = 0; i < 3; i++) {
      if (float(i) >= count) break;
      float ph = fract(uTime / period + float(i) / count + vPhase);
      float r = 0.08 + ph * 0.92;
      float ring = 1.0 - smoothstep(0.0, aa, abs(d - r));
      float fade = (1.0 - ph) * smoothstep(0.0, 0.12, ph);
      acc += ring * fade;
    }
    float op = mix(uOpMin, uOpMax, vUrgency);
    gl_FragColor = vec4(uColor, acc * op * 1.6);
  }
`;

export interface RingSource {
  id: string;
  position: THREE.Vector3;
  urgency: number;   // 0..1
  radius?: number;   // world units
}

export function Rings({ sources }: { sources: RingSource[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null!);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(ACCENT) },
          uTime: { value: 0 },
          uOpMin: { value: STYLE.ring.opacityMin },
          uOpMax: { value: STYLE.ring.opacityMax },
          uPeriodCalm: { value: STYLE.ring.periodCalm },
          uPeriodAlert: { value: STYLE.ring.periodAlert },
        },
        vertexShader: vert,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
      }),
    [],
  );

  const geometry = useMemo(() => {
    const g = new THREE.InstancedBufferGeometry();
    const plane = new THREE.PlaneGeometry(2, 2);
    g.index = plane.index;
    g.setAttribute('position', plane.getAttribute('position'));
    g.setAttribute('uv', plane.getAttribute('uv'));
    return g;
  }, []);

  // Rebuild instance attributes when sources change.
  useEffect(() => {
    const n = Math.max(sources.length, 1);
    const centers = new Float32Array(n * 3);
    const urg = new Float32Array(n);
    const scl = new Float32Array(n);
    const phase = new Float32Array(n);
    sources.forEach((s, i) => {
      centers.set([s.position.x, s.position.y, s.position.z], i * 3);
      urg[i] = THREE.MathUtils.clamp(s.urgency, 0, 1);
      scl[i] = s.radius ?? STYLE.ring.radius;
      phase[i] = hash(s.id);
    });
    geometry.setAttribute('iCenter', new THREE.InstancedBufferAttribute(centers, 3));
    geometry.setAttribute('iUrgency', new THREE.InstancedBufferAttribute(urg, 1));
    geometry.setAttribute('iScale', new THREE.InstancedBufferAttribute(scl, 1));
    geometry.setAttribute('iPhase', new THREE.InstancedBufferAttribute(phase, 1));
    geometry.instanceCount = sources.length;
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  }, [sources, geometry]);

  useFrame(({ clock }) => {
    material.uniforms.uTime.value = clock.elapsedTime;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, Math.max(sources.length, 1)]}
      frustumCulled={false}
      renderOrder={5}
    />
  );
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}
