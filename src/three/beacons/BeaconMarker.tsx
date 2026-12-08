import { useMemo } from 'react';
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import { ACCENT } from '../../style/tokens';

const accentMat = new THREE.MeshBasicMaterial({ color: ACCENT, toneMapped: false });
const squareGeo = new THREE.BoxGeometry(0.26, 0.26, 0.05);
const pillGeo = new THREE.CapsuleGeometry(0.16, 0.6, 6, 14);

export interface BeaconMarkerProps {
  position: THREE.Vector3 | [number, number, number];
  kind?: 'square' | 'pill';
  /** Scale multiplier — map view uses ~3x. */
  size?: number;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onPointerOver?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut?: (e: ThreeEvent<PointerEvent>) => void;
}

/** The only colored object in the scene: a small filled square or pill. */
export function BeaconMarker({ position, kind = 'square', size = 1, onClick, onPointerOver, onPointerOut }: BeaconMarkerProps) {
  const pos = useMemo(() => (Array.isArray(position) ? new THREE.Vector3(...position) : position), [position]);
  return (
    <Billboard position={pos} scale={size} lockX={false} lockY={false} lockZ={false}>
      <mesh
        geometry={kind === 'pill' ? pillGeo : squareGeo}
        material={accentMat}
        renderOrder={6}
        onClick={onClick}
        onPointerOver={onPointerOver}
        onPointerOut={onPointerOut}
      />
      {/* generous invisible hit target */}
      <mesh visible={false} onClick={onClick} onPointerOver={onPointerOver} onPointerOut={onPointerOut}>
        <sphereGeometry args={[1.1, 8, 8]} />
      </mesh>
    </Billboard>
  );
}
