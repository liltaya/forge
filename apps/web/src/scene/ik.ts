// Inverse kinematics of the drawn robot arm: a turntable, two links and a gripper.
// The engine only knows the tool point; the joint angles exist for the picture.

export interface Pose {
  yaw: number;      // about the vertical axis
  shoulder: number; // upper arm above horizontal
  elbow: number;    // forearm relative to the upper arm, negative bends down
  tilt: number;     // gripper above straight down, 0 vertical, pi/2 horizontal
  reachable: boolean;
}

export const ARM = { shoulder: 0.82, reach0: 0.18, upper: 1.12, fore: 1.18, tool: 0.36 };

/** The gripper points down over the belt and forwards into the press. */
export function toolTilt(z: number): number {
  const s = Math.min(1, Math.max(0, (-z - 0.25) / 0.9));
  return (Math.PI / 2) * s * s * (3 - 2 * s);
}

export function solve(base: readonly number[], tool: readonly number[]): Pose {
  const dx = tool[0]! - base[0]!;
  const dz = tool[2]! - base[2]!;
  const yaw = Math.atan2(-dz, dx);
  const tilt = toolTilt(tool[2]!);

  // Wrist position in the vertical plane of the arm.
  const r = Math.hypot(dx, dz) - ARM.tool * Math.sin(tilt) - ARM.reach0;
  const h = tool[1]! + ARM.tool * Math.cos(tilt) - ARM.shoulder;

  const distance = Math.hypot(r, h);
  const cosine =
    (distance ** 2 - ARM.upper ** 2 - ARM.fore ** 2) / (2 * ARM.upper * ARM.fore);
  const reachable = Math.abs(cosine) <= 1;
  const elbow = -Math.acos(Math.min(1, Math.max(-1, cosine)));
  const shoulder =
    Math.atan2(h, r)
    - Math.atan2(ARM.fore * Math.sin(elbow), ARM.upper + ARM.fore * Math.cos(elbow));
  return { yaw, shoulder, elbow, tilt, reachable };
}

/** Tool point of a pose, used to test `solve`. */
export function forward(base: readonly number[], pose: Pose): [number, number, number] {
  const a = pose.shoulder;
  const b = a + pose.elbow;
  const r =
    ARM.reach0 + ARM.upper * Math.cos(a) + ARM.fore * Math.cos(b) + ARM.tool * Math.sin(pose.tilt);
  const h =
    ARM.shoulder + ARM.upper * Math.sin(a) + ARM.fore * Math.sin(b) - ARM.tool * Math.cos(pose.tilt);
  return [base[0]! + r * Math.cos(pose.yaw), h, base[2]! - r * Math.sin(pose.yaw)];
}
