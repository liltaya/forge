import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { bolts, box, cyl, merge, soft, tube, turned } from './geometry';
import { useThermalMaterial } from './materials';
import { signalValue, useCell } from './motion';
import { Part } from './Part';

// PR-301, a four-column press. The die face sits at 1.03 m, just under the tool
// point the robots use, and the ram opens 0.42 m above it.
const DIE = { face: 1.03, x: 0, z: 0.15 };
const STROKE = 0.42;

export function Press({ explode = 0 }: { explode?: number }) {
  const ram = useRef<THREE.Group>(null);
  const die = useThermalMaterial('worn');

  const g = useMemo(() => {
    const corners = [[-0.66, -0.42], [0.66, -0.42], [-0.66, 0.68], [0.66, 0.68]] as const;
    return {
      bed: merge([
        soft(1.66, 0.62, 1.42, 0.02, [0, 0.06, 0.13]),
        box(1.75, 0.06, 1.5, [0, 0, 0.13]),
        box(1.5, 0.1, 1.25, [0, 0.68, 0.13]),
        ...[-0.55, 0.55].map((x) => box(0.05, 0.5, 1.44, [x, 0.1, 0.13])),
      ]),
      columns: merge(corners.flatMap(([x, z]) => [cyl(0.075, 2.15, [x, 1.85, z], 'y', 32)])),
      nuts: merge(corners.flatMap(([x, z]) => [
        cyl(0.125, 0.1, [x, 0.83, z], 'y', 6), cyl(0.125, 0.12, [x, 2.42, z], 'y', 6),
        cyl(0.125, 0.12, [x, 3.02, z], 'y', 6),
      ])),
      crown: merge([
        soft(1.66, 0.46, 1.42, 0.02, [0, 2.49, 0.13]),
        cyl(0.24, 0.34, [0, 3.12, 0.13], 'y', 40),
        cyl(0.29, 0.04, [0, 2.97, 0.13], 'y', 40),
        ...bolts(10, 0.262, 0.016, 0.03, [0, 3.0, 0.13]),
        soft(0.42, 0.26, 0.3, 0.015, [-0.5, 2.95, 0.05]),
      ]),
      lower: merge([
        box(0.72, 0.14, 0.62, [0, 0.78, DIE.z]),
        turned([[0.24, 0], [0.24, 0.1], [0.115, 0.11], [0.085, 0.085], [0.001, 0.085]], [0, 0.92, DIE.z]),
      ]),
      slide: merge([
        soft(1.56, 0.24, 1.3, 0.015, [0, 0.3, 0.13]),
        ...corners.map(([x, z]) => cyl(0.115, 0.36, [x, 0.42, z], 'y', 28)),
      ]),
      rod: cyl(0.13, 0.95, [0, 0.98, 0.13], 'y', 36),
      upper: merge([
        box(0.72, 0.13, 0.62, [0, 0.17, DIE.z]),
        turned([[0.001, 0.03], [0.09, 0.03], [0.12, 0], [0.22, 0], [0.22, 0.17], [0.001, 0.17]], [0, 0, DIE.z]),
      ]),
      hoses: merge([
        tube([[-0.36, 0.86, 0.42], [-0.62, 0.86, 0.9], [-0.62, 0.35, 0.98], [-0.62, 0.35, 0.86]], 0.02, 0.08),
        tube([[0.36, 0.86, 0.42], [0.62, 0.86, 0.9], [0.62, 0.35, 0.98], [0.62, 0.35, 0.86]], 0.02, 0.08),
      ]),
    };
  }, []);

  useCell(({ cell, frame }) => {
    const travel = (signalValue(frame, 'PR-301.ram_travel') ?? 0) / 1000;
    if (ram.current) {
      const goal = DIE.face + 0.02 + STROKE - travel + explode * 0.35;
      ram.current.position.y += (goal - ram.current.position.y) * 0.4;
    }
    const hot = signalValue(frame, 'PR-301.die_temp');
    if (hot !== null) die.paint(hot);
    void cell;
  });

  return (
    <group>
      <Part geometry={g.bed} material="cast" />
      <Part geometry={g.columns} material="steel" />
      <Part geometry={g.nuts} material="dark" />
      <Part geometry={g.crown} material="cast" position={[0, explode * 0.9, 0]} />
      <Part geometry={g.lower} material={die.material} />
      <Part geometry={g.hoses} material="hose" />
      <group ref={ram} position={[0, DIE.face + STROKE, 0]}>
        <Part geometry={g.upper} material={die.material} />
        <Part geometry={g.slide} material="paint" position={[0, explode * 0.3, 0]} />
        <Part geometry={g.rod} material="steel" position={[0, explode * 0.3, 0]} />
      </group>
    </group>
  );
}
