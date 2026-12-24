import { useMemo } from 'react';
import { bolts, box, cyl, merge, torus, turned } from './geometry';
import { useThermalMaterial } from './materials';
import { signalValue, useCell } from './motion';
import { Part } from './Part';

/** T-401: 250 litres of coolant in a vertical tank on legs. */
export function Tank() {
  const shell = useThermalMaterial('machine');
  const g = useMemo(() => ({
    shell: turned(
      [[0.001, 0], [0.2, 0.02], [0.34, 0.08], [0.37, 0.15], [0.37, 0.85], [0.34, 0.92], [0.2, 0.98], [0.001, 1.0]],
      [0, 0.42, 0], 'y', 56,
    ),
    bands: merge([torus(0.372, 0.012, [0, 0.62, 0]), torus(0.372, 0.012, [0, 1.22, 0])]),
    legs: merge([0, 1, 2].flatMap((i) => {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const at = (r: number, y: number): [number, number, number] => [Math.cos(a) * r, y, Math.sin(a) * r];
      return [box(0.06, 0.62, 0.06, at(0.35, 0)), box(0.14, 0.014, 0.14, at(0.35, 0))];
    })),
    fittings: merge([
      cyl(0.12, 0.07, [0, 1.44, 0], 'y', 32), cyl(0.15, 0.025, [0, 1.48, 0], 'y', 32),
      ...bolts(8, 0.132, 0.009, 0.045, [0, 1.485, 0]),
      cyl(0.013, 0.72, [0.12, 0.92, 0.385], 'y', 12),
      cyl(0.03, 0.05, [0.12, 0.56, 0.37], 'z'), cyl(0.03, 0.05, [0.12, 1.28, 0.37], 'z'),
    ]),
  }), []);

  useCell(({ frame }) => {
    const temperature = signalValue(frame, 'T-401.temp');
    if (temperature !== null) shell.paint(temperature);
  });

  return (
    <group>
      <Part geometry={g.shell} material={shell.material} />
      <Part geometry={g.bands} material="frame" />
      <Part geometry={g.legs} material="frame" />
      <Part geometry={g.fittings} material="steel" />
    </group>
  );
}
