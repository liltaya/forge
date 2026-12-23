// HTML labels that follow points in the scene. They live in one ordinary React tree
// next to the canvas; the render loop only moves them.
import { useFrame } from '@react-three/fiber';
import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import type { Vec } from './geometry';

const anchors = new Map<HTMLElement, THREE.Vector3>();

/** Placed in a `.anchors` layer over the canvas, centred on a point of the scene. */
export function Anchor({ at: [x, y, z], children }: { at: Vec; children: ReactNode }) {
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = element.current!;
    anchors.set(own, new THREE.Vector3(x, y, z));
    return () => { anchors.delete(own); };
  }, [x, y, z]);
  return <div className="anchor" ref={element}>{children}</div>;
}

/** Mounted once inside the canvas. */
export function AnchorProjector() {
  const point = useRef(new THREE.Vector3());
  useFrame(({ camera, size }) => {
    for (const [element, position] of anchors) {
      const p = point.current.copy(position).project(camera);
      const visible = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
      element.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) continue;
      const left = ((p.x + 1) / 2) * size.width;
      const top = ((1 - p.y) / 2) * size.height;
      element.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -50%)`;
    }
  });
  return null;
}
