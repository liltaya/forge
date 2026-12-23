import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { box, cyl, extrude, merge, torus, turned } from './geometry';
import { useThermalMaterial } from './materials';
import { signalValue, useCell } from './motion';
import { Part } from './Part';

/** CT-401: finned coils in a V under one axial fan. */
export function Cooler() {
  const fan = useRef<THREE.Group>(null);
  const coil = useThermalMaterial('worn');

  const g = useMemo(() => {
    const blade = new THREE.Shape();
    blade.moveTo(0.1, -0.05);
    blade.quadraticCurveTo(0.35, -0.13, 0.56, -0.09);
    blade.lineTo(0.57, 0.11);
    blade.quadraticCurveTo(0.32, 0.12, 0.1, 0.05);
    // Sheet-metal deck with the round opening for the fan.
    const deck = new THREE.Shape();
    deck.moveTo(-0.89, -0.66).lineTo(0.89, -0.66).lineTo(0.89, 0.66).lineTo(-0.89, 0.66).closePath();
    const opening = new THREE.Path();
    opening.absarc(0, 0, 0.61, 0, Math.PI * 2, true);
    deck.holes.push(opening);
    const one = () => new THREE.ExtrudeGeometry(blade, { depth: 0.008, bevelEnabled: false })
      .applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2 + 0.45));
    return {
      frame: merge([
        ...[[-0.85, -0.62], [0.85, -0.62], [-0.85, 0.62], [0.85, 0.62]].map(([x, z]) =>
          box(0.07, 1.45, 0.07, [x!, 0, z!])),
        box(1.77, 0.07, 0.07, [0, 0.25, 0.62]), box(1.77, 0.07, 0.07, [0, 0.25, -0.62]),
        box(0.07, 0.07, 1.3, [-0.85, 0.25, 0]), box(0.07, 0.07, 1.3, [0.85, 0.25, 0]),
      ]),
      hood: merge([
        extrude(deck, 0.2, [0, 1.52, 0], [Math.PI / 2, 0, 0]),
        turned([[0.6, 0], [0.62, 0.12], [0.66, 0.2], [0.68, 0.2], [0.64, 0], [0.6, 0]], [0, 1.62, 0], 'y', 56),
      ]),
      ends: merge([-0.8, 0.8].map((x) => box(0.03, 1.1, 1.16, [x, 0.32, 0]))),
      coil: merge([-1, 1].flatMap((side) =>
        Array.from({ length: 74 }, (_, i) =>
          box(0.006, 1.12, 0.12, [-0.76 + i * 0.0208, 0.3, side * 0.28], [side * 0.26, 0, 0])))),
      headers: merge([-1, 1].flatMap((side) => [
        cyl(0.04, 1.62, [0, 0.36, side * 0.2], 'x'), cyl(0.04, 1.62, [0, 1.34, side * 0.47], 'x'),
      ])),
      guard: merge([
        ...[0.16, 0.28, 0.4, 0.52, 0.63].map((r) => torus(r, 0.005, [0, 1.84, 0], 'y', 56)),
        ...[0, 1, 2, 3].map((i) => box(1.28, 0.01, 0.012, [0, 1.83, 0], [0, (i * Math.PI) / 4, 0])),
      ]),
      hub: merge([cyl(0.11, 0.12, [0, 0, 0]), cyl(0.12, 0.02, [0, 0.06, 0])]),
      blades: merge(Array.from({ length: 5 }, (_, i) =>
        one().applyMatrix4(new THREE.Matrix4().makeRotationY((i / 5) * Math.PI * 2)))),
    };
  }, []);

  useCell(({ cell, frame, dt }) => {
    // Full speed is about 12 turns a second, drawn at one.
    if (fan.current) fan.current.rotation.y -= cell.fan_speed * 6.5 * dt;
    const outlet = signalValue(frame, 'CT-401.outlet_temp');
    if (outlet !== null) coil.paint(outlet);
  });

  return (
    <group>
      <Part geometry={g.frame} material="frame" />
      <Part geometry={g.hood} material="paint" />
      <Part geometry={g.ends} material="machine" />
      <Part geometry={g.coil} material={coil.material} />
      <Part geometry={g.headers} material="pipe" />
      <Part geometry={g.guard} material="dark" shadow={false} />
      <group ref={fan} position={[0, 1.7, 0]}>
        <Part geometry={g.hub} material="dark" />
        <Part geometry={g.blades} material="machine" />
      </group>
    </group>
  );
}
