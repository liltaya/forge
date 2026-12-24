import { useCursor } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useView, view } from '../view';
import { AnchorProjector } from './Anchors';
import { Billets } from './Billets';
import { Building } from './Building';
import { Conveyor } from './Conveyor';
import { Cooler } from './Cooler';
import { Effects } from './Effects';
import { HydraulicUnit } from './HydraulicUnit';
import { FOG, POSITION } from './layout';
import type { EquipmentId } from './layout';
import { Lights } from './Lights';
import { EnergyColumns, EquipmentTags, SelectionFrame, SensorMarks } from './Marks';
import { MaterialMode } from './materials';
import { Piping } from './Piping';
import { Press } from './Press';
import { Pump } from './Pump';
import { Rig } from './Rig';
import { Robot } from './Robot';
import { Tank } from './Tank';

export const MODELS: Record<EquipmentId, (props: { explode?: number }) => ReactNode> = {
  'CV-101': Conveyor,
  'R-201': () => <Robot index={0} />,
  'R-202': () => <Robot index={1} />,
  'PR-301': Press,
  'HPU-301': HydraulicUnit,
  'P-401': Pump,
  'CT-401': Cooler,
  'T-401': Tank,
};

function Selectable({ id }: { id: EquipmentId }) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  const Model = MODELS[id];
  return (
    <group
      position={POSITION[id]}
      onClick={(event: ThreeEvent<MouseEvent>) => {
        // A drag that turned the camera is not a click.
        if (event.delta > 4) return;
        event.stopPropagation();
        view.select(id);
      }}
      onPointerOver={(event) => { event.stopPropagation(); setHovered(true); }}
      onPointerOut={() => setHovered(false)}
    >
      <Model />
    </group>
  );
}

/** The whole forging cell. */
export default function Cell() {
  const overlay = useView((state) => state.overlay);
  const selected = useView((state) => state.selected) as EquipmentId | null;
  const quality = useView((state) => state.quality);
  const camera = useView((state) => state.camera);
  return (
    <>
      <Canvas
        shadows="percentage" dpr={quality === 'high' ? [1, 2] : 1}
        gl={{ antialias: false, powerPreference: 'high-performance' }}
        onPointerMissed={(event) => { if (event.detail === 2) view.select(null); }}
        role="group" aria-label="3D view of the forging cell"
      >
        <color attach="background" args={['#0e1012']} />
        {camera !== 'isometric' && <fog attach="fog" args={['#0e1012', ...FOG]} />}
        <Rig />
        <Lights />
        <MaterialMode />
        <Building />
        <Piping />
        {(Object.keys(POSITION) as EquipmentId[]).map((id) => <Selectable key={id} id={id} />)}
        <Billets />
        {selected && selected in POSITION && <SelectionFrame id={selected} />}
        {overlay === 'energy' && <EnergyColumns />}
        <AnchorProjector />
        <Effects />
      </Canvas>
      <div className="anchors">
        {overlay === 'sensors' && <SensorMarks />}
        <EquipmentTags />
      </div>
    </>
  );
}
