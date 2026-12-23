// Six-axis style arm. The engine gives the tool point; `solve` finds the joints.
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { bolts, box, cyl, merge, soft, turned } from './geometry';
import { ARM, solve } from './ik';
import { POSITION } from './layout';
import { lerp, useCell } from './motion';
import { Part } from './Part';

/** Tapered cast link from the origin along +x. */
function link(length: number, r0: number, r1: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, r0, Math.PI / 2, (3 * Math.PI) / 2, false);
  shape.lineTo(length, -r1);
  shape.absarc(length, 0, r1, -Math.PI / 2, Math.PI / 2, false);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - 0.03, curveSegments: 18, bevelEnabled: true, bevelSize: 0.015,
    bevelThickness: 0.015, bevelSegments: 3,
  }).translate(0, 0, -depth / 2 + 0.015);
}

export function Robot({ index, base }: { index: 0 | 1; base?: [number, number, number] }) {
  const origin = POSITION[index === 0 ? 'R-201' : 'R-202'];
  const [yaw, shoulder, elbow, wrist, left, right] = [
    useRef<THREE.Group>(null), useRef<THREE.Group>(null), useRef<THREE.Group>(null),
    useRef<THREE.Group>(null), useRef<THREE.Mesh>(null), useRef<THREE.Mesh>(null),
  ];

  const g = useMemo(() => ({
    pedestal: merge([
      box(0.62, 0.03, 0.62, [0, 0, 0]),
      turned([[0.27, 0], [0.27, 0.05], [0.2, 0.09], [0.185, 0.4], [0.21, 0.43], [0.001, 0.43]], [0, 0.03, 0]),
      ...bolts(8, 0.235, 0.018, 0.03, [0, 0.09, 0]),
      soft(0.18, 0.16, 0.14, 0.012, [-0.23, 0.1, 0]),
    ]),
    turret: merge([
      turned([[0.21, 0], [0.22, 0.06], [0.2, 0.12], [0.001, 0.12]], [0, 0.46, 0]),
      soft(0.36, 0.34, 0.13, 0.04, [0.1, 0.56, 0.145]),
      soft(0.36, 0.34, 0.13, 0.04, [0.1, 0.56, -0.145]),
      soft(0.24, 0.2, 0.3, 0.03, [-0.12, 0.56, 0]),
    ]),
    joint: merge([
      cyl(0.145, 0.44, [ARM.reach0, ARM.shoulder, 0], 'z', 36),
      ...bolts(8, 0.11, 0.012, 0.46, [ARM.reach0, ARM.shoulder, 0], 'z'),
    ]),
    upper: merge([link(ARM.upper, 0.135, 0.105, 0.15)]),
    elbowJoint: merge([
      cyl(0.115, 0.31, [0, 0, 0], 'z', 32),
      cyl(0.085, 0.12, [0, 0, 0.21], 'z', 28),
    ]),
    fore: merge([
      link(0.34, 0.115, 0.1, 0.17),
      cyl(0.085, ARM.fore - 0.42, [0.3 + (ARM.fore - 0.42) / 2, 0, 0], 'x', 28, 0.066),
      soft(0.2, 0.13, 0.15, 0.02, [-0.06, 0.04, 0]),
    ]),
    wristJoint: merge([
      cyl(0.068, 0.17, [0, 0, 0], 'z', 24),
      cyl(0.055, 0.13, [0, -0.1, 0], 'y', 24),
      cyl(0.075, 0.025, [0, -0.17, 0], 'y', 24),
      box(0.2, 0.05, 0.085, [0, -0.235, 0]),
    ]),
    finger: merge([
      box(0.022, 0.15, 0.06, [0, -0.39, 0]),
      box(0.034, 0.05, 0.075, [0, -0.395, 0]),
    ]),
    hoses: merge([
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.05, 0.11, 0.1), new THREE.Vector3(0.45, 0.2, 0.11),
          new THREE.Vector3(0.9, 0.17, 0.12), new THREE.Vector3(1.12, 0.05, 0.13),
        ]), 24, 0.018, 8,
      ),
    ]),
  }), []);

  useCell(({ cell, before, k }) => {
    const now = cell.robots[index]!;
    const was = before.robots[index]!;
    const tool = now.tool.map((v, i) => lerp(was.tool[i]!, v, k));
    const pose = solve(origin, tool);
    yaw.current!.rotation.y = pose.yaw;
    shoulder.current!.rotation.z = pose.shoulder;
    elbow.current!.rotation.z = pose.elbow;
    // The gripper keeps its own angle whatever the links do.
    wrist.current!.rotation.z = pose.tilt - pose.shoulder - pose.elbow;

    const place = index === 0 ? 'robot_1' : 'robot_2';
    const holding = cell.billets.some((billet) => billet.place === place);
    const gap = holding || now.phase === 'gripping' ? 0.066 : 0.092;
    left.current!.position.x += (gap - left.current!.position.x) * 0.3;
    right.current!.position.x = -left.current!.position.x;
  });

  return (
    <group position={base}>
      <Part geometry={g.pedestal} material="frame" />
      <group ref={yaw}>
        <Part geometry={g.turret} material="paint" />
        <Part geometry={g.joint} material="dark" />
        <group ref={shoulder} position={[ARM.reach0, ARM.shoulder, 0]}>
          <Part geometry={g.upper} material="paint" />
          <Part geometry={g.hoses} material="hose" />
          <group ref={elbow} position={[ARM.upper, 0, 0]}>
            <Part geometry={g.elbowJoint} material="dark" />
            <Part geometry={g.fore} material="paint" />
            <group ref={wrist} position={[ARM.fore, 0, 0]}>
              <Part geometry={g.wristJoint} material="dark" />
              <Part ref={left} geometry={g.finger} material="steel" position={[0.09, 0, 0]} />
              <Part ref={right} geometry={g.finger} material="steel" position={[-0.09, 0, 0]} />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
