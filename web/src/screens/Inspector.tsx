import { api } from '@backend';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Boundary } from '../components/Boundary';
import { Chart, SERIES_COLORS } from '../components/Chart';
import { Faults } from '../components/Faults';
import { Readings } from '../components/Readings';
import { StatusMark, Tag } from '../components/Tag';
import { useAction } from '../components/useAction';
import { useLive } from '../live';
import { equipmentLevel } from '../status';
import type { Controls, SpectrumData } from '../types';
import { useView, view } from '../view';

const Stage = lazy(() => import('../scene/Stage'));

const EXPLODES = new Set(['CV-101', 'PR-301', 'HPU-301', 'P-401']);

// What each model covers and leaves out. The full list is in
// docs/engineering-models.md.
const NOTES: Record<string, string> = {
  'CV-101': 'Sliding belt with constant friction, rigid gearbox. Belt stretch and start-up slip are not modelled.',
  'R-201': 'The arm is a point mass on a minimum-jerk path. Joint angles are computed for the picture only.',
  'R-202': 'The arm is a point mass on a minimum-jerk path. Joint angles are computed for the picture only.',
  'PR-301': 'Fixed stroke sequence. The die is one temperature node, and metal flow is not modelled.',
  'HPU-301': 'Fixed-displacement pump, unloading valve, gas accumulator, laminar leakage that grows as the oil thins.',
  'P-401': 'Head and power curves with affinity laws. Cavitation lowers the head when the NPSH margin is used up.',
  'CT-401': 'Counter-flow effectiveness-NTU cooler with a proportional fan. Humidity is ignored.',
  'T-401': 'One well-mixed temperature. Level is constant.',
};

export function Inspector({ equipment }: { equipment: string }) {
  const registry = useLive((state) => state.registry);
  const frame = useLive((state) => state.readings);
  const overlay = useView((state) => state.overlay);
  const [explode, setExplode] = useState(0);

  if (!registry || !frame) return <main className="loading">Waiting for the simulation</main>;
  const known = registry.equipment.filter((one) => one.id !== 'CELL');
  const info = known.find((one) => one.id === equipment) ?? known[0]!;
  const id = info.id;
  const motor = registry.machines.find((machine) => machine.equipment === id);

  return (
    <main className="inspector">
      <nav className="inspector-list" aria-label="Machines">
        {known.map((one) => (
          <a key={one.id} href={`#/inspect/${one.id}`} aria-current={one.id === id ? 'page' : undefined} title={one.name}>
            <Tag id={one.id} level={equipmentLevel(frame, one.id)} />
          </a>
        ))}
      </nav>

      <section className="inspector-stage" aria-label={`${id} in 3D`}>
        <Boundary>
          <Suspense fallback={<p className="loading">Building {id}</p>}>
            <Stage id={id as never} explode={EXPLODES.has(id) ? explode : 0} key={id} />
          </Suspense>
        </Boundary>
        <div className="inspector-title">
          <h1><span>{id}</span> {info.name}</h1>
          <p>{NOTES[id]}</p>
        </div>
        <div className="stage-tools">
          {EXPLODES.has(id) && (
            <label>
              Take apart
              <input type="range" min={0} max={1} step={0.01} value={explode} onChange={(event) => setExplode(Number(event.target.value))} />
            </label>
          )}
          <button type="button" aria-pressed={overlay === 'temperature'} onClick={() => view.overlay(overlay === 'temperature' ? 'none' : 'temperature')}>Temperature</button>
          <button type="button" aria-pressed={overlay === 'sensors'} onClick={() => view.overlay(overlay === 'sensors' ? 'none' : 'sensors')}>Sensors</button>
        </div>
      </section>

      <aside className="inspector-side" aria-label="Readings and faults">
        <h2>Simulated readings</h2>
        <Readings equipment={id} />
        <OperatingPoint equipment={id} />
        <Faults equipment={id} key={id} />
      </aside>

      <section className="inspector-bottom">
        {motor ? <Vibration machine={motor.id} equipment={id} /> : (
          <p className="hint">{id} has no motor of its own in the model, so there is no vibration spectrum.</p>
        )}
        {motor && <Datasheet machine={motor.id} />}
      </section>
    </main>
  );
}

function OperatingPoint({ equipment }: { equipment: string }) {
  const controls = useLive((state) => state.readings?.cell.controls);
  const { run, error } = useAction();
  if (!controls) return null;
  const set = (change: Partial<Controls>) => run(() => api.act({ type: 'controls', ...change }));

  const speed = (name: 'conveyor_speed' | 'pump_speed', label: string) => (
    <label>
      {label} <output>{Math.round(controls[name] * 100)} %</output>
      <Slider value={controls[name]} min={0} max={1} step={0.05} onCommit={(value) => set({ [name]: value })} />
    </label>
  );
  const items = {
    'CV-101': (
      <>
        {speed('conveyor_speed', 'Belt drive')}
        <label>
          Billet every <output>{controls.feed_interval} s</output>
          <Slider value={controls.feed_interval} min={5} max={40} step={1} onCommit={(value) => set({ feed_interval: value })} />
        </label>
      </>
    ),
    'P-401': speed('pump_speed', 'Pump drive'),
    'HPU-301': (
      <button type="button" onClick={() => set({ hydraulic_enabled: !controls.hydraulic_enabled })}>
        {controls.hydraulic_enabled ? 'Stop the hydraulic motor' : 'Start the hydraulic motor'}
      </button>
    ),
  }[equipment];
  if (!items) return null;
  return (
    <section className="operating">
      <h3>Set points</h3>
      {items}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

/** Sends the value when the thumb is released, not on every pixel. */
function Slider({ value, onCommit, ...range }: {
  value: number; min: number; max: number; step: number; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <input
      type="range" {...range} value={draft ?? value}
      onChange={(event) => setDraft(Number(event.target.value))}
      onPointerUp={commit} onKeyUp={commit} onBlur={commit}
    />
  );
}

function Vibration({ machine, equipment }: { machine: string; equipment: string }) {
  const [data, setData] = useState<SpectrumData | null>(null);
  const [wide, setWide] = useState(false);
  const speed = useLive((state) => state.readings?.cell.machines.find((m) => m.id === machine)?.speed ?? 0);
  const sheet = useLive((state) => state.registry?.machines.find((m) => m.id === machine));
  const running = useLive((state) => state.readings?.running ?? false);
  // While paused, only a step or a new session changes the spectrum.
  const stopped = useLive((state) => (state.readings?.running ? null : state.readings?.t));
  const level = useLive((state) => state.readings?.alarms[`${equipment}.vibration`] ?? 'normal');

  useEffect(() => {
    let live = true;
    const load = () => api.spectrum(machine).then((next) => live && setData(next), () => undefined);
    void load();
    const timer = running ? window.setInterval(load, 1500) : 0;
    return () => { live = false; window.clearInterval(timer); };
  }, [machine, running, stopped]);

  const limit = wide ? Infinity : 500;
  const shown = useMemo(() => {
    const count = data ? data.frequency.filter((f) => f <= limit).length : 0;
    return {
      x: data?.frequency.slice(0, count) ?? [],
      lines: [{ label: 'velocity', color: SERIES_COLORS[0]!, values: data?.amplitude.slice(0, count) ?? [] }],
    };
  }, [data, limit]);

  const shaft = speed / (2 * Math.PI);
  const markers = [
    { x: shaft, text: `shaft ${shaft.toFixed(1)} Hz` },
    { x: shaft * (sheet?.outer_race_ratio ?? 0), text: `outer race ${(shaft * (sheet?.outer_race_ratio ?? 0)).toFixed(0)} Hz` },
  ].filter((marker) => marker.x > 1);

  return (
    <div className="vibration">
      <div className="chart-head">
        <h3>{machine} vibration spectrum <StatusMark level={level} /></h3>
        <span className="hint">velocity, mm/s RMS per line, Hann window, 12.8 kHz</span>
        <button type="button" aria-pressed={wide} onClick={() => setWide(!wide)}>Full range</button>
      </div>
      <Chart
        {...shown} height={170} xLabel="frequency" markers={wide ? [] : markers}
        label={`Vibration spectrum of ${machine}`}
      />
    </div>
  );
}

function Datasheet({ machine }: { machine: string }) {
  const sheet = useLive((state) => state.registry?.machines.find((m) => m.id === machine));
  const now = useLive((state) => state.readings?.cell.machines.find((m) => m.id === machine));
  if (!sheet || !now) return null;
  const rpm = (w: number) => `${Math.round((w * 60) / (2 * Math.PI))} rpm`;
  const rows: [string, string, string][] = [
    ['Speed', rpm(now.speed), rpm(sheet.rated_speed)],
    ['Air-gap torque', `${now.torque.toFixed(1)} N m`, `${(sheet.rated_power / sheet.rated_speed).toFixed(1)} N m`],
    ['Losses', `${Math.round(now.loss)} W`, `${Math.round(sheet.rated_loss)} W`],
    ['Winding temperature', `${now.winding_temp.toFixed(1)} °C`, `trips at ${sheet.trip_temperature} °C`],
    ['Frame temperature', `${now.frame_temp.toFixed(1)} °C`, ''],
    ['Bearing life used', `${(now.life_used * 100).toFixed(2)} %`, `L10 ${Math.round(sheet.rating_life_hours / 1000)} 000 h`],
  ];
  return (
    <table className="datasheet">
      <caption>{sheet.name}, {sheet.rated_power / 1000} kW</caption>
      <thead><tr><th scope="col">Quantity</th><th scope="col">Now</th><th scope="col">Rated</th></tr></thead>
      <tbody>{rows.map(([name, value, rated]) => <tr key={name}><th scope="row">{name}</th><td>{value}</td><td>{rated}</td></tr>)}</tbody>
    </table>
  );
}
