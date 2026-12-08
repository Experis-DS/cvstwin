import * as THREE from 'three';

/**
 * Albers equal-area conic projection for the contiguous US (the standard
 * "US Albers": φ1 29.5°, φ2 45.5°, origin 23°N / 96°W). Output is in km so
 * the fly-in can scale the map from kilometres to metres around a store.
 */
const D = Math.PI / 180;
const R = 6371; // km
const PHI1 = 29.5 * D;
const PHI2 = 45.5 * D;
const PHI0 = 23 * D;
const LAM0 = -96 * D;
const N = 0.5 * (Math.sin(PHI1) + Math.sin(PHI2));
const C = Math.cos(PHI1) ** 2 + 2 * N * Math.sin(PHI1);
const RHO0 = Math.sqrt(C - 2 * N * Math.sin(PHI0)) / N;

/** Map centre so the nation sits around the origin (roughly Kansas). */
const CENTER = albers(-98.35, 39.5);

function albers(lng: number, lat: number): [number, number] {
  const lam = lng * D;
  const phi = lat * D;
  const rho = Math.sqrt(C - 2 * N * Math.sin(phi)) / N;
  const theta = N * (lam - LAM0);
  return [R * rho * Math.sin(theta), R * (RHO0 - rho * Math.cos(theta))];
}

export function project(lng: number, lat: number, y = 0): THREE.Vector3 {
  const [x, ny] = albers(lng, lat);
  return new THREE.Vector3(x - CENTER[0], y, -(ny - CENTER[1]));
}

export function projectXZ(lng: number, lat: number): [number, number] {
  const [x, ny] = albers(lng, lat);
  return [x - CENTER[0], -(ny - CENTER[1])];
}
