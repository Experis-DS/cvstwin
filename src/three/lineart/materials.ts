import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { STYLE } from '../../style/tokens';

/**
 * Hairline material: screen-space width (px), with a deterministic
 * per-vertex wobble injected into LineMaterial's vertex shader so
 * shared vertices displace together and strokes stay connected.
 */
export interface HairlineOptions {
  color?: string;
  width?: number;      // css px
  opacity?: number;
  wobble?: number;     // css px
  dashed?: boolean;
  dashSize?: number;
  gapSize?: number;
}

const WOBBLE_GLSL = `
  uniform float uWobble;
  uniform float uTime;
  float lw_hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  vec2 lw_jitter(vec3 p) {
    float a = lw_hash(p);
    float b = lw_hash(p + 31.7);
    return (vec2(a, b) - 0.5) * 2.0;
  }
`;

export function makeHairline(opts: HairlineOptions = {}): LineMaterial {
  const mat = new LineMaterial({
    color: new THREE.Color(opts.color ?? STYLE.lineStructure).getHex(),
    linewidth: opts.width ?? STYLE.lineWidth,
    transparent: true,
    opacity: opts.opacity ?? 1,
    worldUnits: false,
    dashed: !!opts.dashed,
    dashSize: opts.dashSize ?? 0.6,
    gapSize: opts.gapSize ?? 0.4,
    alphaToCoverage: false,
    depthWrite: false,
  });
  mat.resolution.set(window.innerWidth, window.innerHeight);
  const wobble = opts.wobble ?? STYLE.wobblePx;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWobble = { value: wobble };
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', WOBBLE_GLSL + '\nvoid main() {')
      .replace(
        'vec4 clipEnd = projectionMatrix * end;',
        `vec4 clipEnd = projectionMatrix * end;
         {
           vec2 px = 2.0 / resolution;
           clipStart.xy += lw_jitter(instanceStart) * uWobble * px * clipStart.w;
           clipEnd.xy   += lw_jitter(instanceEnd)   * uWobble * px * clipEnd.w;
         }`,
      );
    (mat as unknown as { userData: { shader: typeof shader } }).userData.shader = shader;
  };
  mat.userData.baseWidth = mat.linewidth;
  mat.userData.baseOpacity = mat.opacity;
  return mat;
}

/** White face fill with polygon offset so hairlines sit on top cleanly. */
export function makeFill(color = STYLE.bg): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    side: THREE.FrontSide,
  });
}

/**
 * Silhouette outline for curved props: back-face hull pushed along the
 * screen-space normal by a constant pixel width. Reads as a sketched
 * contour that stays 1px at any zoom.
 */
export function makeSilhouette(color = STYLE.lineEmphasis, widthPx = STYLE.lineWidth) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uWidth: { value: widthPx },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
      uOpacity: { value: 1 },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uWidth; uniform vec2 uResolution;
      void main() {
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        vec2 nd = normalize(n.xy + 1e-5);
        clip.xy += nd * (uWidth * 2.0 / uResolution) * clip.w * 1.15;
        gl_Position = clip;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uOpacity;
      void main() { gl_FragColor = vec4(uColor, uOpacity); }`,
  });
}

export const sharedMaterials = {
  fill: makeFill(),
};

/** Keep every screen-space material aware of the viewport. */
export function updateResolution(materials: Iterable<THREE.Material>, w: number, h: number) {
  for (const m of materials) {
    if (m instanceof LineMaterial) m.resolution.set(w, h);
    else if (m instanceof THREE.ShaderMaterial && m.uniforms.uResolution) m.uniforms.uResolution.value.set(w, h);
  }
}
