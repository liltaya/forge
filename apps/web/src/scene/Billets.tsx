import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { BilletView, CellView } from '../types';
import { BELT } from './layout';
import { thermalColor } from './materials';
import { lerp, useCell } from './motion';
import { useView } from '../view';

const MAX = 32;
// Billets are 75 mm bars. They are drawn 1.5 times larger to stay visible from
// the overview.
const SCALE = 1.5;

function positionOf(billet: BilletView, cell: CellView, target: THREE.Vector3): THREE.Vector3 {
  switch (billet.place) {
    case 'robot_1': return target.set(...cell.robots[0]!.tool);
    case 'robot_2': return target.set(...cell.robots[1]!.tool);
    case 'press': return target.set(5.8, 1.12, -2.6);
    default: return target.set(billet.x, BELT.height + 0.055, 0);
  }
}

/** Every billet on the belt, in a gripper or in the press, from engine positions. */
export function Billets() {
  const raw = useRef<THREE.InstancedMesh>(null);
  const forged = useRef<THREE.InstancedMesh>(null);
  const { bar, disc, material } = useMemo(() => ({
    bar: new THREE.CylinderGeometry(0.0375 * SCALE, 0.0375 * SCALE, 0.13, 28).rotateZ(Math.PI / 2),
    disc: new THREE.LatheGeometry(
      [[0.001, 0.02], [0.03, 0.02], [0.034, 0.034], [0.05, 0.034], [0.054, 0.012], [0.066, 0.01], [0.066, -0.014], [0.001, -0.02]]
        .map(([r, y]) => new THREE.Vector2(r! * SCALE, y! * SCALE)), 36,
    ),
    material: new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.75 }),
  }), []);

  const scratch = useMemo(() => ({
    a: new THREE.Vector3(), b: new THREE.Vector3(), o: new THREE.Object3D(), c: new THREE.Color(),
  }), []);

  useCell(({ cell, before, k }) => {
    const thermal = useView.getState().overlay === 'temperature';
    material.metalness = thermal ? 0 : 0.75;
    const { a, b, o, c } = scratch;
    const counts = { raw: 0, forged: 0 };
    for (const billet of cell.billets) {
      const old = before.billets.find((one) => one.n === billet.n);
      positionOf(billet, cell, b);
      if (old) positionOf(old, before, a);
      else a.copy(b);
      o.position.set(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k));
      o.updateMatrix();
      const mesh = billet.forged ? forged.current! : raw.current!;
      const slot = billet.forged ? counts.forged++ : counts.raw++;
      mesh.setMatrixAt(slot, o.matrix);
      mesh.setColorAt(slot, thermal ? thermalColor(billet.temp, c) : c.set('#d3d6d6'));
    }
    for (const [mesh, n] of [[raw.current!, counts.raw], [forged.current!, counts.forged]] as const) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <>
      <instancedMesh ref={raw} args={[bar, material, MAX]} castShadow frustumCulled={false} />
      <instancedMesh ref={forged} args={[disc, material, MAX]} castShadow frustumCulled={false} />
    </>
  );
}

