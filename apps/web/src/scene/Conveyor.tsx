import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { box, cyl, merge, soft } from './geometry';
import { BELT } from './layout';
import { moveBelt } from './materials';
import { Motor } from './Motor';
import { useCell } from './motion';
import { Part } from './Part';

const DRUM = 0.0635; // m, the pulley radius in the engine

/** CV-101, centred on its length. */
export function Conveyor({ explode = 0 }: { explode?: number }) {
  const drums = useRef<THREE.Group>(null);
  const { length: L, height: H, width: W } = BELT;

  const g = useMemo(() => {
    const legs = [-5.4, -3.3, -1.1, 1.1, 3.3, 5.4];
    const beltGeometry = new THREE.BoxGeometry(L, 0.012, W);
    // One texture tile per 0.25 m of belt.
    const uv = beltGeometry.attributes.uv!;
    const p = beltGeometry.attributes.position!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) * 4, p.getZ(i) * 4);
    return {
      rails: merge([-1, 1].flatMap((side) => [
        box(L + 0.1, 0.16, 0.035, [0, H - 0.15, side * (W / 2 + 0.04)]),
        box(L + 0.1, 0.018, 0.07, [0, H - 0.15, side * (W / 2 + 0.055)]),
        box(L + 0.1, 0.018, 0.07, [0, H - 0.008, side * (W / 2 + 0.055)]),
      ])),
      guides: merge([-1, 1].flatMap((side) => [
        cyl(0.011, L - 0.5, [0, H + 0.09, side * (W / 2 + 0.03)], 'x', 10),
        ...Array.from({ length: 13 }, (_, i) =>
          box(0.02, 0.1, 0.02, [-L / 2 + 0.5 + i * 0.885, H, side * (W / 2 + 0.05)])),
      ])),
      legs: merge(legs.flatMap((x) => [
        ...[-1, 1].flatMap((side) => [
          box(0.06, H - 0.15, 0.06, [x, 0.01, side * (W / 2 + 0.04)]),
          box(0.14, 0.014, 0.14, [x, 0, side * (W / 2 + 0.04)]),
        ]),
        box(0.045, 0.045, W + 0.06, [x, 0.24, 0]),
      ])),
      bed: box(L - 0.3, 0.02, W - 0.02, [0, H - 0.035, 0]),
      belt: beltGeometry,
      drum: merge([
        cyl(DRUM, W, [0, 0, 0], 'z', 36),
        ...[0, 1, 2].map((i) => box(0.012, DRUM * 1.5, W + 0.01, [0, -DRUM * 0.75, 0], [0, 0, (i * Math.PI) / 3])),
      ]),
      gearbox: merge([
        soft(0.24, 0.27, 0.17, 0.02, [L / 2 - 0.02, H - 0.2, W / 2 + 0.17]),
        cyl(0.075, 0.08, [L / 2 - 0.02, H - 0.065, W / 2 + 0.275], 'z'),
      ]),
      stop: merge([
        box(0.03, 0.12, W * 0.7, [4.2 - 5.8 + 0.11, H + 0.004, 0]),
        box(0.05, 0.05, 0.12, [4.2 - 5.8 + 0.11, H + 0.05, W / 2 + 0.02]),
      ]),
    };
  }, [L, H, W]);

  useCell(({ cell, dt }) => {
    moveBelt(cell.belt_speed * dt);
    drums.current?.children.forEach((drum) => {
      drum.rotation.z -= (cell.belt_speed / DRUM) * dt;
    });
  });

  return (
    <group>
      <Part geometry={g.rails} material="machine" />
      <Part geometry={g.guides} material="steel" />
      <Part geometry={g.legs} material="frame" />
      <Part geometry={g.bed} material="dark" />
      <Part geometry={g.belt} material="belt" position={[0, H - 0.006, 0]} />
      <Part geometry={g.belt} material="belt" position={[0, H - 0.13, 0]} />
      <group ref={drums}>
        <Part geometry={g.drum} material="worn" position={[L / 2, H - 0.068, 0]} />
        <Part geometry={g.drum} material="worn" position={[-L / 2, H - 0.068, 0]} />
      </group>
      <Part geometry={g.gearbox} material="cast" />
      <Part geometry={g.stop} material="paint" />
      <Motor
        machine="M-101" length={0.24} radius={0.09} explode={explode}
        position={[L / 2 - 0.15, H - 0.065, W / 2 + 0.17]}
      />
    </group>
  );
}
