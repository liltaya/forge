// The coolant loop and the oil lines, and the markers that show flow along them.
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useView } from '../view';
import { cyl, merge, route, torus, tube } from './geometry';
import type { Vec } from './geometry';
import { signalValue, useCell } from './motion';
import { Part } from './Part';

const RACK = 2.72; // m, height of the pipe rack

// Every run is listed in flow direction.
const SUPPLY: Vec[][] = [
  // tank to pump suction
  [[1.05, 0.44, -4.75], [1.05, 0.2, -4.75], [1.7, 0.2, -4.95], [3.7, 0.2, -4.95], [3.7, 0.42, -4.55], [3.31, 0.42, -4.55]],
  // pump discharge to the rack and along it
  [[3.05, 0.78, -4.687], [3.05, RACK, -4.687], [3.05, RACK, -5.35], [8.6, RACK, -5.35], [8.6, 0.55, -5.35], [9.95, 0.55, -5.35]],
  // branch to the die
  [[5.35, RACK, -5.35], [5.35, RACK, -3.75], [5.35, 1.0, -3.75], [5.35, 1.0, -2.75], [5.42, 0.86, -2.6]],
];
const RETURN: Vec[][] = [
  // die to the return header
  [[6.18, 0.86, -2.6], [6.25, 1.0, -2.75], [6.25, 1.0, -3.75], [6.25, RACK - 0.16, -3.75], [6.25, RACK - 0.16, -5.6]],
  // hydraulic unit back along the rack to the cooler
  [[10.2, 0.4, -5.35], [10.45, 0.4, -5.6], [10.45, RACK - 0.16, -5.6], [-1.6, RACK - 0.16, -5.6], [-1.6, 1.34, -5.07]],
  // cooler to tank
  [[-0.2, 0.36, -4.4], [0.35, 0.36, -4.4], [0.35, 1.22, -4.75], [0.7, 1.22, -4.75]],
];
const OIL: Vec[][] = [
  [[9.72, 0.86, -4.1], [9.72, 0.86, -3.6], [8.2, 0.1, -3.6], [7.4, 0.1, -3.6], [7.4, 3.1, -3.6], [5.32, 3.1, -3.35], [5.3, 3.1, -2.75]],
  [[6.1, 3.2, -2.62], [7.52, 3.2, -3.48], [7.52, 0.1, -3.48], [8.2, 0.1, -3.48], [9.4, 0.75, -3.48], [9.4, 0.75, -4.2]],
];

const FLANGES: [Vec, 'x' | 'y' | 'z'][] = [
  [[3.05, 1.6, -4.687], 'y'], [[4.2, RACK, -5.35], 'x'], [[7.2, RACK, -5.35], 'x'],
  [[2.4, RACK - 0.16, -5.6], 'x'], [[7.4, RACK - 0.16, -5.6], 'x'], [[2.4, 0.2, -4.95], 'x'],
  [[5.35, 1.9, -3.75], 'y'], [[6.25, 1.9, -3.75], 'y'],
];

const MARKER_SPACING = 0.42;

function Markers({ runs, radius, speed, color }: {
  runs: Vec[][]; radius: number; speed: () => number; color: string;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const travelled = useRef(0);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({ color, toneMapped: false }), [color],
  );
  const geometry = useMemo(() => {
    const g = new THREE.CylinderGeometry(radius, radius, 0.1, 20, 1, true);
    return g.rotateX(Math.PI / 2);
  }, [radius]);
  const { paths, count } = useMemo(() => {
    const list = runs.map((points) => {
      const path = route(points);
      const length = path.getLength();
      return { path, length, count: Math.max(1, Math.floor(length / MARKER_SPACING)) };
    });
    return { paths: list, count: list.reduce((sum, one) => sum + one.count, 0) };
  }, [runs]);

  const helper = useMemo(() => new THREE.Object3D(), []);
  useCell(({ dt }) => {
    const instanced = mesh.current;
    if (!instanced) return;
    instanced.visible = useView.getState().overlay === 'flow' && speed() > 0.005;
    if (!instanced.visible) return;
    travelled.current += speed() * dt;
    let i = 0;
    for (const { path, length, count: n } of paths) {
      for (let k = 0; k < n; k++) {
        const u = ((k * (length / n) + travelled.current) % length) / length;
        path.getPointAt(u, helper.position);
        const ahead = path.getTangentAt(u);
        helper.lookAt(helper.position.x + ahead.x, helper.position.y + ahead.y, helper.position.z + ahead.z);
        helper.updateMatrix();
        instanced.setMatrixAt(i++, helper.matrix);
      }
    }
    instanced.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} visible={false} />;
}

export function Piping() {
  const flow = useRef(0);
  const oil = useRef(0);
  const g = useMemo(() => {
    const r = 0.034;
    return {
      supply: merge(SUPPLY.map((points) => tube(points, r))),
      back: merge(RETURN.map((points) => tube(points, r))),
      oil: merge(OIL.map((points) => tube(points, 0.021, 0.1))),
      flanges: merge([
        ...FLANGES.flatMap(([at, axis]) => [cyl(0.066, 0.045, at, axis, 24)]),
        // gate valve on the pump discharge
        cyl(0.05, 0.13, [3.05, 1.25, -4.687], 'y'), cyl(0.028, 0.2, [3.05, 1.25, -4.56], 'z'),
        torus(0.085, 0.009, [3.05, 1.25, -4.46], 'z'),
      ]),
      hangers: merge([-0.6, 1.5, 3.6, 5.8, 8, 10].flatMap((x) => [
        cyl(0.012, 0.42, [x, RACK + 0.14, -5.48], 'y', 8),
        cyl(0.02, 0.5, [x, RACK - 0.21, -5.48], 'z', 8),
      ])),
    };
  }, []);

  useCell(({ frame, cell }) => {
    // Mean velocity in a 40 mm pipe.
    // Missing readings leave the markers out.
    flow.current = (signalValue(frame, 'P-401.flow') ?? 0) / 6e4 / 1.257e-3;
    oil.current = ['closing', 'pressing', 'opening'].includes(cell.press) ? 1.4 : 0;
  });

  return (
    <group>
      <Part geometry={g.supply} material="pipe" />
      <Part geometry={g.back} material="pipe" />
      <Part geometry={g.oil} material="hose" />
      <Part geometry={g.flanges} material="worn" />
      <Part geometry={g.hangers} material="frame" />
      <Markers runs={SUPPLY} radius={0.041} speed={() => flow.current} color="#3cc8ea" />
      <Markers runs={RETURN} radius={0.041} speed={() => flow.current} color="#c9774a" />
      <Markers runs={OIL} radius={0.028} speed={() => oil.current} color="#e8ecee" />
    </group>
  );
}
