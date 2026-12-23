// Small vocabulary for building machines out of primitives. Everything returns a
// positioned BufferGeometry, and `merge` joins the pieces that share a material so
// a machine costs a handful of draw calls instead of a hundred.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Vec = [number, number, number];
type Axis = 'x' | 'y' | 'z';

export const place = (g: THREE.BufferGeometry, [x, y, z]: Vec, turn: Vec = [0, 0, 0]) => {
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
  return g.translate(x, y, z);
};

/** Box centred on x and z, standing on y. */
export const box = (w: number, h: number, d: number, at: Vec, turn?: Vec) =>
  place(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), at, turn);

/** The same with softened edges, for castings and sheet-metal covers. */
export const soft = (w: number, h: number, d: number, r: number, at: Vec, turn?: Vec) =>
  place(new RoundedBoxGeometry(w, h, d, 2, r).translate(0, h / 2, 0), at, turn);

const AXIS: Record<Axis, Vec> = { x: [0, 0, -Math.PI / 2], y: [0, 0, 0], z: [Math.PI / 2, 0, 0] };

/** Cylinder centred at a point, along an axis. */
export const cyl = (r: number, length: number, at: Vec, axis: Axis = 'y', segments = 28, r2 = r) =>
  place(new THREE.CylinderGeometry(r2, r, length, segments), at, AXIS[axis]);

export const torus = (r: number, tube: number, at: Vec, axis: Axis = 'y', segments = 40) =>
  place(
    new THREE.TorusGeometry(r, tube, 10, segments).rotateX(Math.PI / 2),
    at,
    AXIS[axis],
  );

export const sphere = (r: number, at: Vec, segments = 18) =>
  place(new THREE.SphereGeometry(r, segments, segments / 2), at);

/** Turned part: [radius, position] pairs along an axis. */
export function turned(profile: [number, number][], at: Vec, axis: Axis = 'y', segments = 40) {
  // Faces point outwards only when the profile runs towards +y, so a profile that
  // encloses its volume the other way round is reversed.
  const enclosed = profile.slice(1).reduce(
    (sum, [r, y], i) => sum + ((r + profile[i]![0]) / 2) * (y - profile[i]![1]), 0,
  );
  const points = profile.map(([r, y]) => new THREE.Vector2(r, y));
  if (enclosed < 0) points.reverse();
  return place(new THREE.LatheGeometry(points, segments), at, AXIS[axis]);
}

/** Bolts around a flange. */
export const bolts = (count: number, circle: number, r: number, h: number, at: Vec, axis: Axis = 'y') =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    const head = new THREE.CylinderGeometry(r, r, h, 6)
      .translate(Math.cos(a) * circle, 0, Math.sin(a) * circle);
    return place(head, at, AXIS[axis]);
  });

/** Pipe route with rounded corners. */
export function route(points: Vec[], bend = 0.12): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  const p = points.map((point) => new THREE.Vector3(...point));
  let from = p[0]!;
  for (let i = 1; i < p.length - 1; i++) {
    const corner = p[i]!;
    const before = corner.clone().add(from.clone().sub(corner).setLength(bend));
    const after = corner.clone().add(p[i + 1]!.clone().sub(corner).setLength(bend));
    path.add(new THREE.LineCurve3(from, before));
    path.add(new THREE.QuadraticBezierCurve3(before, corner, after));
    from = after;
  }
  path.add(new THREE.LineCurve3(from, p.at(-1)!));
  return path;
}

export const tube = (points: Vec[], r: number, bend = 0.12, segments = 12) => {
  const path = route(points, bend);
  return new THREE.TubeGeometry(path, Math.ceil(path.getLength() * 9) + points.length * 10, r, segments);
};

/** Flat outline pushed along z, centred on it. */
export const extrude = (shape: THREE.Shape, depth: number, at: Vec, turn?: Vec, bevel = 0) =>
  place(
    new THREE.ExtrudeGeometry(shape, {
      depth, curveSegments: 20, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel,
      bevelSegments: 2,
    }).translate(0, 0, -depth / 2),
    at,
    turn,
  );

export function merge(parts: (THREE.BufferGeometry | THREE.BufferGeometry[])[]): THREE.BufferGeometry {
  const flat = parts.flat().map((part) => {
    const plain = part.index ? part.toNonIndexed() : part;
    for (const name of Object.keys(plain.attributes)) {
      if (name !== 'position' && name !== 'normal') plain.deleteAttribute(name);
    }
    return plain;
  });
  const merged = mergeGeometries(flat);
  if (!merged) throw new Error('geometry parts could not be merged');
  merged.computeBoundingSphere();
  return merged;
}
