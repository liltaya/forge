// Floor, back wall, steelwork and electrical scenery. None of it is modelled.
import { useMemo } from 'react';
import * as THREE from 'three';
import { bolts, box, extrude, merge, soft, tube } from './geometry';
import { M } from './materials';
import { Part } from './Part';

function beam(height: number, flange: number, thickness: number): THREE.Shape {
  const [h, w, t] = [height / 2, flange / 2, thickness / 2];
  const shape = new THREE.Shape();
  const outline: [number, number][] = [
    [-w, -h], [w, -h], [w, -h + 2 * t], [t, -h + 2 * t], [t, h - 2 * t], [w, h - 2 * t],
    [w, h], [-w, h], [-w, h - 2 * t], [-t, h - 2 * t], [-t, -h + 2 * t], [-w, -h + 2 * t],
  ];
  outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  return shape;
}

export function Building() {
  const g = useMemo(() => {
    const columns = [-2.9, 1.0, 4.9, 8.8, 12.7];
    const section = beam(0.22, 0.2, 0.018);
    const stripe = (w: number, d: number, x: number, z: number) => box(w, 0.004, d, [x, 0.002, z]);
    return {
      steel: merge([
        ...columns.map((x) => extrude(section, 4.6, [x, 2.3, -6.15], [Math.PI / 2, 0, 0])),
        ...columns.map((x) => box(0.4, 0.03, 0.4, [x, 0, -6.15])),
        ...columns.flatMap((x) => bolts(4, 0.16, 0.018, 0.05, [x, 0.04, -6.15])),
        extrude(section, 16.4, [4.9, 4.7, -6.15], [0, Math.PI / 2, 0]),
      ]),
      wall: merge([
        box(17, 1.15, 0.12, [4.9, 0, -6.55]),
        ...Array.from({ length: 58 }, (_, i) => box(0.17, 3.7, 0.05, [-3.45 + i * 0.29, 1.15, -6.54])),
        box(17, 3.7, 0.04, [4.9, 1.15, -6.58]),
      ]),
      tray: merge([
        ...[-0.14, 0.14].map((z) => box(15.6, 0.07, 0.012, [4.9, 3.42, -5.75 + z])),
        ...Array.from({ length: 52 }, (_, i) => box(0.025, 0.012, 0.28, [-2.8 + i * 0.3, 3.42, -5.75])),
        ...columns.map((x) => box(0.05, 0.05, 0.5, [x, 3.36, -5.88])),
      ]),
      cables: merge([-0.08, -0.03, 0.02, 0.07].map((z) =>
        tube([[-2.6, 3.455, -5.75 + z], [11.5 + z, 3.455, -5.75 + z], [11.5 + z, 2.05, -5.2]], 0.016, 0.1, 8))),
      cabinets: merge([
        ...[11.1, 11.95].map((x) => soft(0.82, 1.95, 0.55, 0.012, [x, 0.1, -5.15])),
      ]),
      cabinetTrim: merge([
        box(1.7, 0.1, 0.57, [11.52, 0, -5.15]),
        ...[11.1, 11.95].flatMap((x) => [
          box(0.02, 0.16, 0.03, [x + 0.34, 1.0, -4.865]),
          box(0.34, 0.22, 0.012, [x - 0.1, 1.5, -4.87]),
          ...[0, 1, 2, 3].map((i) => box(0.3, 0.012, 0.012, [x, 0.35 + i * 0.035, -4.87])),
        ]),
      ]),
      conduits: merge([
        tube([[11.7, 0.03, -4.8], [11.7, 0.03, 0.45], [11.45, 0.03, 0.45], [11.45, 0.6, 0.45]], 0.018, 0.1, 8),
        tube([[11.5, 0.03, -4.8], [11.5, 0.03, -4.3], [10.6, 0.03, -4.3]], 0.018, 0.1, 8),
        tube([[-2.9, 3.45, -5.75], [-2.9, 3.45, -4.6], [-1.9, 1.5, -4.6]], 0.016, 0.15, 8),
      ]),
      posts: merge([
        ...fencePosts().map(([x, z]) => box(0.05, 1.9, 0.05, [x, 0, z])),
        ...fencePosts().map(([x, z]) => box(0.16, 0.012, 0.16, [x, 0, z])),
      ]),
      lines: merge([
        stripe(12.6, 0.07, 5.8, 1.55), stripe(12.6, 0.07, 5.8, 2.75),
        stripe(0.07, 1.27, -0.5, 2.15), stripe(0.07, 1.27, 12.1, 2.15),
        ...[1.6, 3.7, 5.8, 7.9, 10].map((x) => stripe(0.6, 0.07, x, 2.15)),
      ]),
    };
  }, []);

  const panels = useMemo(() => merge(fencePanels().map(([a, b]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return new THREE.PlaneGeometry(length, 1.65)
      .rotateY(-Math.atan2(b[1] - a[1], b[0] - a[0]))
      .translate((a[0] + b[0]) / 2, 1.03, (a[1] + b[1]) / 2);
  })), []);
  const mesh = useMemo(() => {
    // Rebuild coordinates so the wire mesh keeps its size on every panel.
    const p = panels.attributes.position!;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      uv[2 * i] = (p.getX(i) + p.getZ(i)) * 11;
      uv[2 * i + 1] = p.getY(i) * 11;
    }
    panels.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return panels;
  }, [panels]);

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[4.9, 0, -1.2]} receiveShadow material={M.floor}>
        <planeGeometry args={[90, 70]} />
      </mesh>
      <Part geometry={g.wall} material="wall" receive={false} />
      <Part geometry={g.steel} material="frame" />
      <Part geometry={g.tray} material="machine" />
      <Part geometry={g.cables} material="rubber" />
      <Part geometry={g.cabinets} material="machine" />
      <Part geometry={g.cabinetTrim} material="dark" />
      <Part geometry={g.conduits} material="pipe" />
      <Part geometry={g.posts} material="frame" />
      <Part geometry={mesh} material="fence" shadow={false} />
      <Part geometry={g.lines} material="marking" shadow={false} />
    </group>
  );
}

// The guard runs behind the belt on both sides of the robots.
function fencePanels(): [[number, number], [number, number]][] {
  const left: [number, number][] = [[2.35, -0.75], [2.35, -2.2], [2.35, -3.65]];
  const right: [number, number][] = [[8.95, -0.75], [8.95, -2.2], [8.95, -3.55]];
  const pairs = (points: [number, number][]) =>
    points.slice(1).map((point, i) => [points[i]!, point] as [[number, number], [number, number]]);
  return [...pairs(left), ...pairs(right)];
}

function fencePosts(): [number, number][] {
  const seen = new Map<string, [number, number]>();
  for (const [a, b] of fencePanels()) for (const p of [a, b]) seen.set(p.join(), p);
  return [...seen.values()];
}

