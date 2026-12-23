import type { ReactNode, Ref } from 'react';
import type * as THREE from 'three';
import { M } from './materials';
import type { MaterialName } from './materials';

interface PartProps {
  geometry: THREE.BufferGeometry;
  material: MaterialName | THREE.Material;
  position?: [number, number, number];
  rotation?: [number, number, number];
  shadow?: boolean;   // casts
  receive?: boolean;
  ref?: Ref<THREE.Mesh>;
  children?: ReactNode;
}

/** A mesh with a shared or custom material that casts and receives shadows. */
export function Part({ geometry, material, shadow = true, receive = true, ...rest }: PartProps) {
  return (
    <mesh
      geometry={geometry}
      material={typeof material === 'string' ? M[material] : material}
      castShadow={shadow}
      receiveShadow={receive}
      {...rest}
    />
  );
}
