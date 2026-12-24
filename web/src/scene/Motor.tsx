// Foot-mounted induction motor with fins, fan cowl and terminal box. The shaft
// points along +x from the origin. `explode` pulls the parts apart along the axis
// and shows what is inside.
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { bolts, box, cyl, extrude, merge, soft, torus, turned } from './geometry';
import { useThermalMaterial } from './materials';
import { SHAFT_SLOWDOWN, useCell } from './motion';
import { Part } from './Part';

interface MotorProps {
  machine: string;       // engine tag, such as M-401
  length: number;        // stator frame, m
  radius: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  explode?: number;      // 0 to 1
}

function finnedFrame(r: number, length: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const fins = 36;
  for (let i = 0; i < fins; i++) {
    const a = (i / fins) * Math.PI * 2;
    const step = (Math.PI * 2) / fins;
    const points: [number, number][] = [
      [r * 0.9, a], [r * 0.9, a + step * 0.62], [r, a + step * 0.68], [r, a + step * 0.94],
    ];
    points.forEach(([radius, angle], k) => {
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      if (i === 0 && k === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
  }
  shape.closePath();
  const bore = new THREE.Path();
  bore.absarc(0, 0, r * 0.8, 0, Math.PI * 2, true);
  shape.holes.push(bore);
  return extrude(shape, length, [-length / 2, 0, 0], [0, Math.PI / 2, 0]);
}

export function Motor({ machine, length: L, radius: R, position, rotation, explode = 0 }: MotorProps) {
  const winding = useThermalMaterial('copper');
  const frame = useThermalMaterial('cast');
  const shaft = useRef<THREE.Group>(null);

  const g = useMemo(() => ({
    frame: merge([
      finnedFrame(R, L),
      soft(L * 0.42, R * 0.62, R * 0.95, 0.012, [-L * 0.45, R * 0.86, 0]),
      ...[-0.2, -0.8].flatMap((k) =>
        [-1, 1].map((side) => box(L * 0.16, R * 0.75, R * 0.42, [L * k, -R * 1.28, side * R * 0.72]))),
    ]),
    front: merge([
      turned([[0.001, 0.05], [R * 0.34, 0.05], [R * 0.4, 0.03], [R * 0.94, 0.012], [R * 0.98, -0.02], [R * 0.98, -0.045], [R * 0.7, -0.045], [0.001, -0.02]], [0, 0, 0], 'x'),
      ...bolts(6, R * 0.86, R * 0.055, 0.014, [0.02, 0, 0], 'x'),
    ]),
    back: turned([[R * 0.98, 0.045], [R * 0.98, 0.01], [R * 0.9, -0.012], [R * 0.3, -0.03], [0.001, -0.03]], [-L, 0, 0], 'x'),
    cowl: merge([
      turned([[R * 0.99, 0], [R * 0.99, -R * 0.62], [R * 0.9, -R * 0.74], [R * 0.72, -R * 0.78]], [-L, 0, 0], 'x'),
      ...[0.22, 0.4, 0.58].map((k) => torus(R * k, R * 0.018, [-L - R * 0.78, 0, 0], 'x')),
      ...[0, 1, 2, 3].map((i) => new THREE.BoxGeometry(R * 0.02, R * 1.44, R * 0.03).rotateX((i * Math.PI) / 4).translate(-L - R * 0.78, 0, 0)),
    ]),
    stator: merge([
      ...Array.from({ length: 14 }, (_, i) =>
        turned([[R * 0.5, 0], [R * 0.78, 0], [R * 0.78, L * 0.036], [R * 0.5, L * 0.036], [R * 0.5, 0]], [-L * 0.79 + i * L * 0.043, 0, 0], 'x')),
    ]),
    coils: merge([
      torus(R * 0.64, R * 0.1, [-L * 0.14, 0, 0], 'x'),
      torus(R * 0.64, R * 0.1, [-L * 0.86, 0, 0], 'x'),
    ]),
    rotor: merge([
      cyl(R * 0.47, L * 0.6, [-L * 0.5, 0, 0], 'x', 40),
      ...Array.from({ length: 22 }, (_, i) => {
        const a = (i / 22) * Math.PI * 2;
        return cyl(R * 0.03, L * 0.61, [-L * 0.5, Math.cos(a) * R * 0.45, Math.sin(a) * R * 0.45], 'x', 6);
      }),
    ]),
    rings: merge([
      torus(R * 0.4, R * 0.05, [-L * 0.19, 0, 0], 'x'),
      torus(R * 0.4, R * 0.05, [-L * 0.81, 0, 0], 'x'),
    ]),
    shaft: merge([
      cyl(R * 0.16, L * 1.42, [-L * 0.45, 0, 0], 'x'),
      box(R * 0.4, R * 0.05, R * 0.06, [L * 0.17, R * 0.145, 0]),
    ]),
    bearing: merge([
      torus(R * 0.29, R * 0.045, [0, 0, 0], 'x'),
      torus(R * 0.18, R * 0.03, [0, 0, 0], 'x'),
      ...Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return new THREE.SphereGeometry(R * 0.05, 10, 8)
          .translate(0, Math.cos(a) * R * 0.235, Math.sin(a) * R * 0.235);
      }),
    ]),
    fan: merge(
      Array.from({ length: 7 }, (_, i) =>
        box(R * 0.3, R * 0.52, R * 0.04, [-L - R * 0.32, R * 0.16, 0])
          .applyMatrix4(new THREE.Matrix4().makeRotationX((i / 7) * Math.PI * 2))),
    ),
  }), [L, R]);

  useCell(({ cell, dt }) => {
    const view = cell.machines.find((one) => one.id === machine);
    if (!view) return;
    winding.paint(view.winding_temp);
    frame.paint(view.frame_temp);
    if (shaft.current) shaft.current.rotation.x += view.speed * SHAFT_SLOWDOWN * dt;
  });

  const e = explode * L;
  const open = explode > 0.01;
  return (
    <group position={position} rotation={rotation}>
      <Part geometry={g.front} material={frame.material} position={[e * 1.15, 0, 0]} />
      <Part geometry={g.frame} material={frame.material} position={[0, e * 1.35, 0]} />
      <Part geometry={g.back} material={frame.material} position={[-e * 1.15, 0, 0]} />
      <Part geometry={g.cowl} material="dark" position={[-e * 2.1, 0, 0]} />
      <group ref={shaft}>
        <Part geometry={g.shaft} material="steel" />
        <Part geometry={g.fan} material="paint" position={[-e * 1.5, 0, 0]} />
        {open && (
          <>
            <Part geometry={g.rotor} material="worn" />
            <Part geometry={g.rings} material={winding.material} />
            <Part geometry={g.bearing} material="steel" position={[-L * 0.03 + e * 0.62, 0, 0]} />
            <Part geometry={g.bearing} material="steel" position={[-L * 0.97 - e * 0.62, 0, 0]} />
          </>
        )}
      </group>
      {open && (
        <group position={[0, e * 0.72, 0]}>
          <Part geometry={g.stator} material="machine" />
          <Part geometry={g.coils} material={winding.material} />
        </group>
      )}
    </group>
  );
}
