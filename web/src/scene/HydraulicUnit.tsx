import { useMemo } from 'react';
import { bolts, box, cyl, merge, soft, tube, turned } from './geometry';
import { useThermalMaterial } from './materials';
import { Motor } from './Motor';
import { signalValue, useCell } from './motion';
import { Part } from './Part';

/** HPU-301: oil tank with the motor and pump on top, accumulator and oil cooler. */
export function HydraulicUnit({ explode = 0 }: { explode?: number }) {
  const oil = useThermalMaterial('cast');
  const g = useMemo(() => ({
    tank: merge([
      soft(1.7, 0.62, 0.95, 0.018, [-0.1, 0.12, 0]),
      box(1.78, 0.03, 1.03, [-0.1, 0.735, 0]),
      ...[-0.75, -0.4, -0.05, 0.3].map((x) => box(0.02, 0.5, 0.97, [x, 0.18, 0])),
    ]),
    feet: merge([
      box(1.7, 0.12, 0.09, [-0.1, 0, 0.36]), box(1.7, 0.12, 0.09, [-0.1, 0, -0.36]),
      soft(0.26, 0.2, 0.5, 0.012, [-0.62, 0.765, 0]),
    ]),
    trims: merge([
      cyl(0.16, 0.02, [-0.62, 0.42, 0.485], 'z', 32), ...bolts(8, 0.135, 0.01, 0.03, [-0.62, 0.42, 0.485], 'z'),
      cyl(0.045, 0.1, [0.6, 0.8, -0.32]), cyl(0.06, 0.03, [0.6, 0.86, -0.32]),
      box(0.05, 0.36, 0.02, [0.55, 0.25, 0.48]),
    ]),
    glass: box(0.03, 0.3, 0.025, [0.55, 0.28, 0.482]),
    pump: merge([
      turned([[0.14, 0], [0.14, 0.05], [0.115, 0.07], [0.115, 0.17], [0.14, 0.19], [0.14, 0.22]], [-0.02, 1.0, 0], 'x'),
      soft(0.24, 0.24, 0.22, 0.02, [0.32, 0.88, 0]),
      cyl(0.05, 0.1, [0.46, 1.0, 0], 'x'),
      ...bolts(6, 0.122, 0.01, 0.24, [0.09, 1.0, 0], 'x'),
    ]),
    manifold: merge([
      box(0.3, 0.18, 0.24, [0.42, 0.765, 0.27]),
      ...[0.33, 0.43, 0.53].map((x) => box(0.055, 0.14, 0.09, [x, 0.94, 0.22])),
      cyl(0.035, 0.16, [0.42, 0.85, 0.43], 'z'),
    ]),
    gauge: merge([cyl(0.05, 0.03, [0.3, 1.13, 0.33], 'z', 28), cyl(0.012, 0.15, [0.3, 1.02, 0.32])]),
    accumulator: merge([
      turned([[0.001, 0], [0.05, 0.005], [0.105, 0.06], [0.115, 0.12], [0.115, 0.88], [0.1, 0.96], [0.05, 1.01], [0.001, 1.02]], [1.02, 0.52, 0.1]),
      cyl(0.035, 0.16, [1.02, 0.45, 0.1]),
    ]),
    bracket: merge([
      box(0.05, 1.55, 0.05, [1.02, 0, -0.08]), box(0.3, 0.03, 0.4, [1.02, 0, 0.02]),
      box(0.26, 0.05, 0.03, [1.02, 0.75, -0.04]), box(0.26, 0.05, 0.03, [1.02, 1.25, -0.04]),
    ]),
    cooler: merge([
      ...Array.from({ length: 14 }, (_, i) => box(0.012, 0.42, 0.17, [0.84 - 0.02 + i * 0.016 - 0.12, 0.16, -0.62])),
    ]),
    coolerEnds: merge([
      box(0.025, 0.48, 0.21, [0.69, 0.13, -0.62]), box(0.025, 0.48, 0.21, [0.93, 0.13, -0.62]),
    ]),
    lines: merge([
      tube([[0.46, 1.0, 0], [0.62, 1.0, 0], [0.62, 0.86, 0.2], [0.56, 0.86, 0.27]], 0.018, 0.05),
      tube([[0.57, 0.82, 0.3], [0.78, 0.82, 0.3], [0.78, 0.4, 0.3], [1.02, 0.4, 0.3], [1.02, 0.4, 0.1]], 0.018, 0.06),
      tube([[0.7, 0.35, 0], [0.8, 0.35, 0], [0.8, 0.35, -0.5]], 0.02, 0.06),
    ]),
  }), []);

  useCell(({ frame }) => {
    const temperature = signalValue(frame, 'HPU-301.oil_temp');
    if (temperature !== null) oil.paint(temperature);
  });

  const e = explode;
  return (
    <group>
      <Part geometry={g.tank} material={oil.material} />
      <Part geometry={g.feet} material="frame" />
      <Part geometry={g.trims} material="steel" />
      <Part geometry={g.glass} material="glass" />
      <Part geometry={g.pump} material="machine" position={[e * 0.75, e * 0.35, 0]} />
      <Part geometry={g.manifold} material="worn" position={[0, 0, e * 0.55]} />
      <Part geometry={g.gauge} material="paint" position={[0, 0, e * 0.55]} />
      <Part geometry={g.accumulator} material="dark" position={[e * 0.6, 0, 0]} />
      <Part geometry={g.bracket} material="frame" position={[e * 0.6, 0, 0]} />
      <Part geometry={g.cooler} material="steel" position={[0, 0, -e * 0.5]} />
      <Part geometry={g.coolerEnds} material="machine" position={[0, 0, -e * 0.5]} />
      <Part geometry={g.lines} material="pipe" />
      <Motor
        machine="M-301" length={0.52} radius={0.19} explode={e}
        position={[-0.05, 1.0 + e * 0.35, 0]}
      />
    </group>
  );
}
