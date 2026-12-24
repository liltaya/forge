// Cameras: orbit with presets, isometric, and walking at eye height.
import { CameraControls, CameraControlsImpl, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useView } from '../view';
import { FOG, HOME, ISO, POSITION, SIZE, VIEWPOINT, standBack } from './layout';
import type { EquipmentId } from './layout';

const EYE = 1.68;       // m
const WALK_SPEED = 2.4; // m/s

export function Rig() {
  const mode = useView((state) => state.camera);
  const selected = useView((state) => state.selected);
  const recentre = useView((state) => state.recentre);
  // Changing the default camera replaces the controls, so the presets follow the
  // instance and not a ref.
  const controls = useThree((state) => state.controls) as unknown as CameraControlsImpl | null;
  const placed = useRef<CameraControlsImpl | null>(null);
  const get = useThree((state) => state.get);
  const scene = useThree((state) => state.scene);

  useEffect(() => {
    const c = controls;
    if (!c || mode === 'walk') return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const smooth = placed.current === c && !calm;
    placed.current = c;
    if (mode === 'isometric') {
      void c.setLookAt(...ISO.position, ...ISO.target, false);
      return;
    }
    const { width, height } = get().size;
    const k = standBack(width, height);
    if (scene.fog instanceof THREE.Fog) Object.assign(scene.fog, { near: FOG[0] * k, far: FOG[1] * k });
    if (selected && selected in POSITION) {
      const id = selected as EquipmentId;
      const [x, y, z] = POSITION[id];
      const [dx, dy, dz] = VIEWPOINT[id];
      const aim = SIZE[id].height * 0.5;
      void c.setLookAt(x + dx * k, y + dy * k, z + dz * k, x, y + aim, z, smooth);
    } else {
      const [ex, ey, ez] = HOME.position;
      const [tx, ty, tz] = HOME.target;
      void c.setLookAt(tx + (ex - tx) * k, ty + (ey - ty) * k, tz + (ez - tz) * k, tx, ty, tz, smooth);
    }
  }, [controls, get, scene, mode, selected, recentre]);

  return (
    <>
      <PerspectiveCamera makeDefault={mode !== 'isometric'} fov={mode === 'walk' ? 62 : 32} near={0.1} far={90} position={HOME.position} />
      <OrthographicCamera makeDefault={mode === 'isometric'} zoom={66} near={0.1} far={120} position={ISO.position} />
      {mode === 'walk' ? <Walk /> : (
        <CameraControls
          key={mode} makeDefault
          minDistance={1.2} maxDistance={34} maxPolarAngle={Math.PI / 2 - 0.03}
          smoothTime={0.35} dollySpeed={0.6}
        />
      )}
    </>
  );
}

/** Drag to look, W A S D or the arrow keys to move. */
function Walk() {
  const { camera, gl } = useThree();
  const keys = useRef(new Set<string>());
  const angle = useRef({ yaw: 0.25, pitch: -0.12 });

  useEffect(() => {
    camera.position.set(7.4, EYE, 3.4);
    const down = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, select, textarea, button')) return;
      keys.current.add(event.code);
      if (event.code.startsWith('Arrow')) event.preventDefault();
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.code);
    const clear = () => keys.current.clear();
    const move = (event: PointerEvent) => {
      if (!(event.buttons & 1)) return;
      angle.current.yaw += event.movementX * 0.0032;
      angle.current.pitch = THREE.MathUtils.clamp(angle.current.pitch + event.movementY * 0.0032, -1.2, 1.1);
    };
    const element = gl.domElement;
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    element.addEventListener('pointermove', move);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      element.removeEventListener('pointermove', move);
    };
  }, [camera, gl]);

  useFrame((_, delta) => {
    const pressed = (...codes: string[]) => (codes.some((code) => keys.current.has(code)) ? 1 : 0);
    const forward = pressed('KeyW', 'ArrowUp') - pressed('KeyS', 'ArrowDown');
    const side = pressed('KeyD', 'ArrowRight') - pressed('KeyA', 'ArrowLeft');
    const { yaw, pitch } = angle.current;
    const step = WALK_SPEED * Math.min(delta, 0.1) / Math.max(1, Math.hypot(forward, side));
    camera.position.x += (-Math.sin(yaw) * forward + Math.cos(yaw) * side) * step;
    camera.position.z += (-Math.cos(yaw) * forward - Math.sin(yaw) * side) * step;
    camera.position.x = THREE.MathUtils.clamp(camera.position.x, -4, 14);
    camera.position.z = THREE.MathUtils.clamp(camera.position.z, -5.9, 8);
    camera.position.y = EYE;
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
  });
  return null;
}
