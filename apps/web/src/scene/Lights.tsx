import { Environment, Lightformer } from '@react-three/drei';
import { useView } from '../view';

/** One rig for every canvas: overhead strip lights, one key light, no image files. */
export function Lights({ target = [5.3, 0, -2] }: { target?: [number, number, number] }) {
  const high = useView((state) => state.quality === 'high');
  const [x, , z] = target;
  return (
    <>
      <hemisphereLight args={['#dbe3e6', '#1a1d1f', 0.55]} />
      <directionalLight
        key={high ? 'high' : 'low'}
        position={[x - 5.5, 11, z + 7.5]}
        intensity={3.2}
        color="#fff1df"
        castShadow
        shadow-mapSize={high ? [4096, 4096] : [2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
      >
        <orthographicCamera attach="shadow-camera" args={[-10, 10, 8, -8, 1, 30]} />
        <object3D attach="target" position={[5.5, -11, -7.5]} />
      </directionalLight>
      <directionalLight position={[x + 9, 5, z - 6]} intensity={1.1} color="#a9cfe0" />
      <Environment resolution={high ? 256 : 64} frames={1}>
        <color attach="background" args={['#15191c']} />
        {[-6, -2, 2, 6].map((offset) => (
          <Lightformer
            key={offset} form="rect" intensity={3.2} color="#f4f8fa"
            position={[offset, 6, 0]} rotation-x={Math.PI / 2} scale={[1.1, 11, 1]}
          />
        ))}
        <Lightformer form="rect" intensity={1.6} color="#dfeaf0" position={[0, 2.5, 9]} scale={[14, 2.4, 1]} />
        <Lightformer form="rect" intensity={0.9} color="#8fc7de" position={[-10, 2, 0]} rotation-y={Math.PI / 2} scale={[10, 2, 1]} />
      </Environment>
    </>
  );
}
