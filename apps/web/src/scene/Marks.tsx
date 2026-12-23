// Selection frame, equipment tags and the energy columns.
import { Html } from '@react-three/drei';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Tag } from '../components/Tag';
import { reading } from '../format';
import { useLive } from '../live';
import { equipmentLevel } from '../status';
import { useView, view } from '../view';
import { box, merge } from './geometry';
import { EQUIPMENT_IDS, POSITION, SIZE } from './layout';
import type { EquipmentId } from './layout';
import { signalValue, useCell } from './motion';
import { SENSORS } from './sensors';

const CYAN = new THREE.MeshBasicMaterial({ color: '#3cc8ea', toneMapped: false });
const COLUMN = new THREE.MeshBasicMaterial({
  color: '#3cc8ea', transparent: true, opacity: 0.34, toneMapped: false, depthWrite: false,
});

/** Corner brackets on the floor, like a selection in a CAD view. */
export function SelectionFrame({ id }: { id: EquipmentId }) {
  const [w, d] = SIZE[id].foot;
  const geometry = useMemo(() => {
    const [x, z, arm, t] = [w / 2 + 0.12, d / 2 + 0.12, 0.3, 0.028];
    return merge([-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [
      box(arm, 0.006, t, [i * (x - arm / 2), 0.006, j * z]),
      box(t, 0.006, arm, [i * x, 0.006, j * (z - arm / 2)]),
    ])));
  }, [w, d]);
  return <mesh geometry={geometry} material={CYAN} position={POSITION[id]} />;
}

const OVERLAY_SIGNAL: Partial<Record<string, Partial<Record<EquipmentId, string>>>> = {
  temperature: {
    'CV-101': 'CV-101.winding_temp', 'PR-301': 'PR-301.die_temp', 'HPU-301': 'HPU-301.oil_temp',
    'P-401': 'P-401.winding_temp', 'CT-401': 'CT-401.outlet_temp', 'T-401': 'T-401.temp',
  },
  energy: {
    'CV-101': 'CV-101.power', 'R-201': 'R-201.power', 'R-202': 'R-202.power',
    'HPU-301': 'HPU-301.power', 'P-401': 'P-401.power', 'CT-401': 'CT-401.power',
  },
  flow: { 'P-401': 'P-401.flow', 'HPU-301': 'HPU-301.pressure' },
};

/** Tag over each machine, with the reading that matters in the current overlay. */
export function EquipmentTags() {
  const overlay = useView((state) => state.overlay);
  const selected = useView((state) => state.selected);
  const readings = useLive((state) => state.readings);
  const signals = useLive((state) => state.signals);

  return EQUIPMENT_IDS.map((id) => {
    const [x, , z] = POSITION[id];
    const { height } = SIZE[id];
    const name = OVERLAY_SIGNAL[overlay]?.[id];
    const entry = name ? signals.get(name) : undefined;
    const value = entry ? (readings?.values[entry.index] ?? null) : null;
    const anchor: [number, number, number] = id === 'CV-101' ? [1.2, 0.95, 0.3] : [x, height + 0.22, z];
    return (
      <Html key={id} position={anchor} center zIndexRange={[20, 0]} className="tag-anchor">
        <button
          type="button" className="tag-button" data-selected={selected === id}
          onClick={() => view.select(selected === id ? null : id)}
          aria-label={`Select ${id}`} aria-pressed={selected === id}
        >
          <Tag id={id} level={equipmentLevel(readings, id)} />
          {entry && (
            <span className="tag-reading">
              {reading(value, entry.info)} <i>{entry.info.unit}</i>
            </span>
          )}
        </button>
      </Html>
    );
  });
}

/** Column heights are electrical power, 0.18 m per kilowatt. */
export function EnergyColumns() {
  const group = useRef<THREE.Group>(null);
  const geometry = useMemo(() => new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0), []);
  const ids = Object.keys(OVERLAY_SIGNAL.energy!) as EquipmentId[];

  useCell(({ frame }) => {
    group.current?.children.forEach((column, i) => {
      const power = signalValue(frame, OVERLAY_SIGNAL.energy![ids[i]!]!) ?? 0;
      const goal = Math.max(0.01, power * 0.18);
      column.scale.y += (goal - column.scale.y) * 0.18;
    });
  });

  return (
    <group ref={group}>
      {ids.map((id) => {
        const [w, d] = SIZE[id].foot;
        const [x, , z] = id === 'CV-101' ? [11.4, 0, 0.45] : POSITION[id];
        const r = id === 'CV-101' ? 0.35 : Math.min(w, d) / 2 + 0.1;
        return (
          <mesh key={id} geometry={geometry} material={COLUMN} position={[x, 0.01, z]} scale={[r, 0.01, r]} />
        );
      })}
    </group>
  );
}

/** Where the simulated instruments sit. */
export function SensorMarks({ only, origin }: { only?: EquipmentId; origin?: boolean }) {
  const selected = useView((state) => state.selected);
  const readings = useLive((state) => state.readings);
  const signals = useLive((state) => state.signals);
  return SENSORS.filter((sensor) => !only || sensor.equipment === only).map((sensor) => {
    const [x, y, z] = origin ? [0, 0, 0] : POSITION[sensor.equipment];
    const [dx, dy, dz] = sensor.at;
    const labelled = only !== undefined || selected === sensor.equipment;
    return (
      <Html key={sensor.name} position={[x + dx, y + dy, z + dz]} center zIndexRange={[15, 0]} className="sensor-anchor">
        <span className="sensor" data-labelled={labelled}>
          <span className="sensor-dot" />
          {labelled && (
            <span className="sensor-label">
              <b>{sensor.name}</b>
              {sensor.signals.map((id) => {
                const entry = signals.get(id);
                if (!entry) return null;
                const value = readings?.values[entry.index] ?? null;
                return <span key={id}>{reading(value, entry.info)} <i>{entry.info.unit}</i></span>;
              })}
            </span>
          )}
        </span>
      </Html>
    );
  });
}
