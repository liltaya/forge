import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { bolts, box, cyl, extrude, merge, turned } from './geometry';
import { Motor } from './Motor';
import { SHAFT_SLOWDOWN, useCell } from './motion';
import { Part } from './Part';

// P-401: close-coupled centrifugal pump on a base frame. The axis is at y = 0.42.
export const PUMP = { axis: 0.42, casing: 0.3, suction: 0.56, discharge: 0.78 };

function volute(): THREE.Shape {
  const shape = new THREE.Shape();
  const n = 120;
  for (let i = 0; i <= n; i++) {
    const a = -(i / n) * Math.PI * 2;
    const r = 0.135 + 0.05 * (i / n);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.lineTo(0.185, 0.24);
  shape.lineTo(0.09, 0.24);
  shape.lineTo(0.09, 0.1);
  return shape;
}

export function Pump({ explode = 0 }: { explode?: number }) {
  const impeller = useRef<THREE.Group>(null);
  const g = useMemo(() => ({
    base: merge([
      box(1.2, 0.09, 0.07, [-0.08, 0, 0.2]), box(1.2, 0.09, 0.07, [-0.08, 0, -0.2]),
      ...[-0.6, -0.05, 0.44].map((x) => box(0.08, 0.07, 0.4, [x, 0.01, 0])),
      box(0.62, 0.085, 0.3, [-0.35, 0.09, 0]),
      box(0.14, 0.17, 0.2, [0.3, 0.09, 0]),
    ]),
    casing: merge([
      extrude(volute(), 0.09, [0.3, 0.42, 0], [0, Math.PI / 2, 0], 0.012),
      turned([[0.055, 0.21], [0.055, 0.06], [0.1, 0.02], [0.1, 0]], [0.35, 0.42, 0], 'x'),
      cyl(0.095, 0.022, [0.55, 0.42, 0], 'x'),
      cyl(0.048, 0.14, [0.3, 0.7, -0.137]),
      cyl(0.09, 0.022, [0.3, 0.77, -0.137]),
      ...bolts(4, 0.075, 0.009, 0.034, [0.55, 0.42, 0], 'x'),
      ...bolts(4, 0.07, 0.009, 0.034, [0.3, 0.77, -0.137]),
    ]),
    bracket: merge([
      turned([[0.06, 0.06], [0.15, 0.06], [0.15, 0.04], [0.1, 0.02], [0.085, -0.1], [0.13, -0.13], [0.13, -0.15], [0.06, -0.15]], [0.19, 0.42, 0], 'x'),
      ...bolts(8, 0.135, 0.009, 0.016, [0.245, 0.42, 0], 'x'),
    ]),
    impeller: merge([
      turned([[0.02, 0.035], [0.035, 0.02], [0.115, 0.0], [0.115, -0.008], [0.02, -0.008]], [0, 0, 0], 'x'),
      ...Array.from({ length: 6 }, (_, i) => {
        const blade = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.012, 0.035, 0), new THREE.Vector3(0.012, 0.075, 0.03),
          new THREE.Vector3(0.008, 0.095, 0.065),
        ]);
        return new THREE.TubeGeometry(blade, 14, 0.008, 6)
          .applyMatrix4(new THREE.Matrix4().makeRotationX((i / 6) * Math.PI * 2));
      }),
    ]),
  }), []);

  useCell(({ cell, dt }) => {
    const speed = cell.machines[2]?.speed ?? 0;
    if (impeller.current) impeller.current.rotation.x += speed * SHAFT_SLOWDOWN * dt;
  });

  const e = explode;
  return (
    <group>
      <Part geometry={g.base} material="frame" />
      <Part geometry={g.casing} material="machine" position={[e * 0.95, 0, 0]} />
      <Part geometry={g.bracket} material="cast" position={[e * 0.42, 0, 0]} />
      {explode > 0.01 && (
        <group ref={impeller} position={[0.3 + e * 0.62, PUMP.axis, 0]}>
          <Part geometry={g.impeller} material="copper" />
        </group>
      )}
      <Motor machine="M-401" length={0.34} radius={0.125} position={[0.03, PUMP.axis, 0]} explode={explode} />
    </group>
  );
}
