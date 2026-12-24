import { CameraControls, CameraControlsImpl, PerspectiveCamera } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { Fog } from 'three';
import { AnchorProjector } from './Anchors';
import { MODELS } from './Cell';
import { Effects } from './Effects';
import { SIZE, VIEWPOINT, standBack } from './layout';
import type { EquipmentId } from './layout';
import { Lights } from './Lights';
import { SensorMarks } from './Marks';
import { M, MaterialMode } from './materials';
import { useView } from '../view';

/** One machine on an empty floor, for the inspector. */
export default function Stage({ id, explode }: { id: EquipmentId; explode: number }) {
  const quality = useView((state) => state.quality);
  const overlay = useView((state) => state.overlay);
  const Model = MODELS[id];
  const robot = id === 'R-201' || id === 'R-202';

  return (
    <>
      <Canvas shadows="percentage" dpr={quality === 'high' ? [1, 2] : 1} gl={{ antialias: false }} role="group" aria-label={`3D view of ${id}`}>
        <color attach="background" args={['#0e1012']} />
        <fog attach="fog" args={['#0e1012', 7, 15]} />
        <PerspectiveCamera makeDefault fov={30} near={0.05} far={60} position={[3, 3, 6]} />
        <CameraControls makeDefault minDistance={0.8} maxDistance={30} maxPolarAngle={Math.PI / 2 - 0.03} smoothTime={0.3} />
        <Framing id={id} explode={explode} />
        <Lights target={[0, 0, 0]} />
        <MaterialMode />
        <mesh rotation-x={-Math.PI / 2} receiveShadow material={M.stage}>
          <circleGeometry args={[30, 64]} />
        </mesh>
        <gridHelper args={[60, 120, '#3a434a', '#272e33']} position={[0, 0.003, 0]} />
        <Model explode={robot ? 0 : explode} />
        <AnchorProjector />
        <Effects />
      </Canvas>
      <div className="anchors">
        {overlay === 'sensors' && explode < 0.05 && <SensorMarks only={id} origin />}
      </div>
    </>
  );
}

// Tall machines and moving arms need a wider view than the overview preset, and the belt
// is seen from its drive end.
const ROOM: Partial<Record<EquipmentId, number>> = { 'R-201': 1.35, 'R-202': 1.35, 'CT-401': 1.25, 'T-401': 1.1 };
const VIEW: typeof VIEWPOINT = { ...VIEWPOINT, 'CV-101': [10.2, 4.2, 6.6] };

/** Exploded parts need room, so the camera backs off with them. */
function Framing({ id, explode }: { id: EquipmentId; explode: number }) {
  const controls = useThree((state) => state.controls) as unknown as CameraControlsImpl | null;
  const scene = useThree((state) => state.scene);
  const { width, height } = useThree((state) => state.size);
  useEffect(() => {
    const [x, y, z] = VIEW[id];
    const k = (ROOM[id] ?? 1) * (1 + explode * 0.32) * standBack(width, height);
    const aim = SIZE[id].height * (0.48 + explode * 0.12);
    // The fog hides the edge of the floor, so it moves back with the camera.
    if (scene.fog instanceof Fog) {
      const distance = Math.hypot(x, y, z) * k;
      Object.assign(scene.fog, { near: 1.1 * distance, far: Math.max(15, 2 * distance) });
    }
    void controls?.setLookAt(x * k, y * k + 0.1, z * k, 0, aim, 0, true);
  }, [controls, scene, id, explode, width, height]);
  return null;
}
