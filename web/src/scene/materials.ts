// Shared materials. In the temperature view everything without a modelled
// temperature turns dark, so only real values carry colour.
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useView } from '../view';

const standard = (color: string, roughness: number, metalness: number, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

function texture(size: number, draw: (c: CanvasRenderingContext2D, s: number) => void, repeat = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.setScalar(repeat);
  map.anisotropy = 8;
  return map;
}

// Repeatable value noise, so the floor looks the same on every load.
function noise(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const beltMesh = texture(128, (c, s) => {
  c.fillStyle = '#6a7074';
  c.fillRect(0, 0, s, s);
  c.strokeStyle = '#25292c';
  c.lineWidth = 7;
  for (let i = 0; i <= 4; i++) {
    c.beginPath();
    c.moveTo(0, (i * s) / 4);
    for (let k = 0; k <= 8; k++) c.lineTo((k * s) / 8, (i * s) / 4 + (k % 2 ? s / 9 : 0));
    c.stroke();
  }
});

const fence = texture(64, (c, s) => {
  c.clearRect(0, 0, s, s);
  c.strokeStyle = '#ffffff';
  c.lineWidth = 5;
  c.strokeRect(0, 0, s, s);
});

const concrete = (() => {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const image = c.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const [cell, weight] of [[128, 0.5], [32, 0.3], [8, 0.14], [2, 0.06]] as const) {
        const gx = Math.floor(x / cell);
        const gy = Math.floor(y / cell);
        const fx = (x / cell) % 1;
        const fy = (y / cell) % 1;
        const n = size / cell;
        const at = (i: number, j: number) => noise((i % n) + cell, (j % n) + cell);
        const top = at(gx, gy) * (1 - fx) + at(gx + 1, gy) * fx;
        const bottom = at(gx, gy + 1) * (1 - fx) + at(gx + 1, gy + 1) * fx;
        v += weight * (top * (1 - fy) + bottom * fy);
      }
      const i = 4 * (y * size + x);
      const g = 128 + (v - 0.5) * 110;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = g;
      image.data[i + 3] = 255;
    }
  }
  c.putImageData(image, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(13, 10);
  map.anisotropy = 8;
  return map;
})();

export const M = {
  paint: standard('#d8dad6', 0.38, 0.03),
  frame: standard('#40474c', 0.5, 0.4),
  dark: standard('#1f2326', 0.7, 0.2),
  machine: standard('#77818a', 0.5, 0.3),
  cast: standard('#5c6a73', 0.46, 0.3),
  steel: standard('#b4bbbf', 0.28, 0.95),
  worn: standard('#7a7f83', 0.45, 0.85),
  pipe: standard('#a1abb1', 0.32, 0.9),
  copper: standard('#b9764c', 0.35, 0.95),
  rubber: standard('#17191b', 0.9, 0),
  hose: standard('#202427', 0.6, 0.1),
  glass: standard('#20343c', 0.12, 0.2),
  belt: standard('#8b9195', 0.5, 0.7, { map: beltMesh }),
  fence: standard('#5c666d', 0.6, 0.4, {
    opacity: 0.6,
    alphaMap: fence, transparent: true, side: THREE.DoubleSide, depthWrite: false,
  }),
  marking: standard('#767d81', 0.8, 0),
  floor: standard('#494f52', 0.48, 0.1, { roughnessMap: concrete, bumpMap: concrete, bumpScale: 0.35 }),
  // Matt, because the inspector looks along the open floor towards the back light.
  stage: standard('#383e41', 0.95, 0),
  wall: standard('#343a3e', 0.8, 0.1),
} satisfies Record<string, THREE.MeshStandardMaterial>;

export const CYAN = new THREE.MeshBasicMaterial({ color: '#3cc8ea', toneMapped: false });
export const COLUMN = new THREE.MeshBasicMaterial({
  color: '#3cc8ea', transparent: true, opacity: 0.34, toneMapped: false, depthWrite: false,
});

export type MaterialName = keyof typeof M;

const beltTexture = beltMesh;
export const moveBelt = (metres: number) => {
  beltTexture.offset.x = (beltTexture.offset.x - metres * 4) % 1;
};

// ---------------------------------------------------------------- temperature

const STOPS: [number, THREE.Color][] = [
  [20, '#2a3136'], [50, '#5a3f55'], [90, '#a04b4b'], [130, '#d97f3c'], [180, '#f3c65b'], [430, '#fff4d6'],
].map(([t, c]) => [t as number, new THREE.Color(c as string)]);

export const THERMAL_STOPS = STOPS.map(([t, color]) => ({ t, css: `#${color.getHexString()}` }));

export function thermalColor(temperature: number, target: THREE.Color): THREE.Color {
  const last = STOPS.at(-1)!;
  if (temperature >= last[0]) return target.copy(last[1]);
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i]!;
    const [t0, c0] = STOPS[i - 1]!;
    if (temperature < t1) {
      return target.lerpColors(c0, c1, Math.max(0, (temperature - t0) / (t1 - t0)));
    }
  }
  return target.copy(last[1]);
}

const DARK = new THREE.Color('#23282c');
const base = new Map(
  Object.values(M).map((material) => [
    material, { color: material.color.clone(), metalness: material.metalness },
  ]),
);
let mix = 0;

/**
 * Fades the shared materials. Mounted once per canvas. A shared material remembers
 * every renderer that drew it, so it is released when the canvas goes away; three.js
 * uploads it again for the next one.
 */
export function MaterialMode() {
  useEffect(() => () => {
    for (const material of [...Object.values(M), CYAN, COLUMN]) material.dispose();
    for (const map of [beltMesh, fence, concrete]) map.dispose();
  }, []);
  useFrame((_, dt) => {
    const goal = useView.getState().overlay === 'temperature' ? 1 : 0;
    if (mix === goal) return;
    const next = mix + Math.sign(goal - mix) * Math.min(dt * 4, Math.abs(goal - mix));
    mix = next;
    for (const [material, original] of base) {
      material.color.lerpColors(original.color, DARK, next);
      material.metalness = original.metalness * (1 - next);
    }
  });
  return null;
}

/**
 * A copy of a shared material that shows a temperature. Call `paint(celsius)` from
 * a frame callback.
 */
export function useThermalMaterial(name: MaterialName) {
  return useMemo(() => {
    const material = M[name].clone();
    const original = base.get(M[name])!;
    const hot = new THREE.Color();
    const paint = (temperature: number) => {
      thermalColor(temperature, hot);
      material.color.lerpColors(original.color, hot, mix);
      material.metalness = original.metalness * (1 - mix);
      material.emissive.copy(hot);
      material.emissiveIntensity = 0.55 * mix;
    };
    return { material, paint };
  }, [name]);
}
