import { api } from '@backend';
import { useEffect, useMemo, useState } from 'react';
import { Chart } from '../components/Chart';
import { StatusMark, Tag } from '../components/Tag';
import { useAction } from '../components/useAction';
import { after, clock, duration, reading } from '../format';
import { useLive } from '../live';
import type { Action, Departure, Experiment, Registry, Scenario, Signal } from '../types';
import { Spread } from './Spread';

const HEALTHY = '#8a949b';
const VARIANT = '#c9774a';
const LINK_LOSS = 'communication_loss'; // a link is up or down, so it has no severity

interface Form {
  kind: string;
  target: string;
  severity: number;
  start: number;
  ramp: number;
  minutes: number;
  feed: number;
  pump: number;
  ambient: number;
  seed: number;
}

const PRESETS: [string, Partial<Form>][] = [
  ['Pump motor loses its cooling air', { kind: 'motor_cooling_blocked', target: 'M-401', severity: 100, ramp: 1, minutes: 120 }],
  ['Cooler fan stops on a hot day', { kind: 'cooler_fan_failure', target: '', severity: 100, ramp: 0, minutes: 120, ambient: 35 }],
  ['Pump suction blocks', { kind: 'suction_blockage', target: '', severity: 100, ramp: 5, minutes: 60 }],
  ['Hydraulic unit leaks inside', { kind: 'hydraulic_leak', target: '', severity: 80, ramp: 5, minutes: 90 }],
  ['Something jams the belt', { kind: 'conveyor_obstruction', target: '', severity: 100, ramp: 0, minutes: 60 }],
];
const DEFAULT: Form = {
  kind: 'motor_cooling_blocked', target: 'M-401', severity: 100, start: 10, ramp: 1, minutes: 120,
  feed: 10, pump: 100, ambient: 22, seed: 1,
};

function targets(kind: string, registry: Registry): string[] {
  switch (registry.faults.find((fault) => fault.id === kind)?.target) {
    case 'machine': return registry.machines.map((machine) => machine.id);
    case 'signal': return registry.signals.filter((signal) => signal.physical).map((signal) => signal.id);
    case 'equipment': return registry.equipment.filter((one) => one.id !== 'CELL').map((one) => one.id);
    default: return [];
  }
}

function toScenario(form: Form, name: string): Scenario {
  const actions: { at: number; action: Action }[] = [];
  if (form.feed !== 10 || form.pump !== 100) {
    actions.push({ at: 0, action: { type: 'controls', feed_interval: form.feed, pump_speed: form.pump / 100 } });
  }
  actions.push({
    at: form.start * 60,
    action: {
      type: 'fault', kind: form.kind, target: form.target, ramp: form.ramp * 60,
      severity: form.kind === LINK_LOSS ? 1 : form.severity / 100,
    },
  });
  return {
    name, seed: form.seed, duration: form.minutes * 60, actions,
    parameters: form.ambient === 22 ? {} : { 'ambient.temperature': form.ambient },
  };
}

export function Lab() {
  const registry = useLive((state) => state.registry);
  const [form, setForm] = useState<Form>(DEFAULT);
  const [result, setResult] = useState<{ data: Experiment; scenario: Scenario } | null>(null);
  const [busy, setBusy] = useState(false);
  const { run, error } = useAction();

  if (!registry) return <main className="loading">Waiting for the simulation</main>;
  const patch = (change: Partial<Form>) => setForm((old) => ({ ...old, ...change }));
  const options = targets(form.kind, registry);
  const fault = registry.faults.find((one) => one.id === form.kind)!;
  const title = `${fault.name}${form.target ? `, ${form.target}` : ''}`;

  const submit = async () => {
    setBusy(true);
    const scenario = toScenario(form, title);
    const data = await run(() => api.experiment(scenario));
    if (data) setResult({ data, scenario });
    setBusy(false);
  };

  const number = (name: keyof Form, label: string, unit: string, min: number, max: number, step = 1) => (
    <label>
      {label}
      <span className="with-unit">
        <input
          type="number" min={min} max={max} step={step} value={form[name]} required
          onChange={(event) => patch({ [name]: event.target.valueAsNumber })}
        />
        {unit}
      </span>
    </label>
  );

  return (
    <main className="lab">
      <form className="lab-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2>Experiment</h2>
        <p className="hint">
          Runs the cell twice from the same seed, once healthy and once with the fault. Everything that
          differs afterwards was caused by the fault.
        </p>
        <label>
          Start from
          <select value="" onChange={(event) => patch({ ...DEFAULT, ...PRESETS[Number(event.target.value)]![1] })}>
            <option value="" disabled>an example</option>
            {PRESETS.map(([name], i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </label>
        <h3>Fault</h3>
        <label>
          Kind
          <select value={form.kind} onChange={(event) => patch({ kind: event.target.value, target: targets(event.target.value, registry)[0] ?? '' })}>
            {registry.faults.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
          </select>
        </label>
        {options.length > 0 && (
          <label>
            Where
            <select value={form.target} onChange={(event) => patch({ target: event.target.value })}>
              {options.map((one) => <option key={one}>{one}</option>)}
            </select>
          </label>
        )}
        <p className="hint">{fault.mechanism}.</p>
        <div className="lab-pair">
          {form.kind !== LINK_LOSS && number('severity', 'Severity', '%', 5, 100, 5)}
          {number('ramp', 'Builds up over', 'min', 0, 60)}
          {number('start', 'Starts after', 'min', 1, 200)}
          {number('minutes', 'Run for', 'min', 5, 240)}
        </div>
        <h3>Operating conditions</h3>
        <div className="lab-pair">
          {number('feed', 'Billet every', 's', 5, 60)}
          {number('pump', 'Pump speed', '%', 30, 100, 5)}
          {number('ambient', 'Ambient', '°C', 2, 45)}
          {number('seed', 'Seed', '', 0, 9999)}
        </div>
        <button type="submit" className="button-primary" disabled={busy}>
          {busy ? 'Running both twins' : 'Run experiment'}
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      {result ? <Results {...result} registry={registry} /> : (
        <section className="lab-empty">
          <h2>{busy ? 'Simulating' : 'No experiment yet'}</h2>
          <p>
            {busy
              ? `Two runs of ${duration(form.minutes * 60)} each. The first takes about fifteen seconds.`
              : 'Pick an example or describe a fault, then run it. The result shows which readings left the healthy run, in what order, and what it cost.'}
          </p>
        </section>
      )}
    </main>
  );
}

const SUMMARY: [string, string, (value: number) => string][] = [
  ['parts', 'Parts forged', (v) => v.toFixed(0)],
  ['energy_kwh', 'Electrical energy, kWh', (v) => v.toFixed(2)],
  ['energy_per_part_wh', 'Energy per part, Wh', (v) => v.toFixed(1)],
  ['peak_power_kw', 'Peak power, kW', (v) => v.toFixed(1)],
  ['alarms', 'Alarms raised', (v) => v.toFixed(0)],
];

function Results({ data, scenario, registry }: { data: Experiment; scenario: Scenario; registry: Registry }) {
  const faultAt = scenario.actions.find((one) => one.action.type === 'fault')!.at;
  const [until, setUntil] = useState(scenario.duration - faultAt);
  useEffect(() => setUntil(scenario.duration - faultAt), [data, scenario, faultAt]);

  const infos = useMemo(() => new Map(registry.signals.map((signal) => [signal.id, signal])), [registry]);
  const first = useMemo(() => {
    // The clearest reading of every affected machine, in the order the fault reached
    // them, then the next clearest until six charts are full.
    const clarity = (one: Departure) => Math.abs(one.change ?? 0) / one.threshold;
    const ranked = data.propagation
      .filter((one) => infos.get(one.signal)!.unit !== 'mm' && one.signal !== 'CELL.power')
      .sort((a, b) => clarity(b) - clarity(a));
    const best = ranked.filter((one, i) => ranked.findIndex((r) => r.equipment === one.equipment) === i);
    return [...best, ...ranked.filter((one) => !best.includes(one))]
      .slice(0, 6)
      .sort((a, b) => a.time - b.time);
  }, [data, infos]);

  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(scenario, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'scenario.json';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="lab-results">
      <header>
        <h2>{scenario.name}</h2>
        <button type="button" onClick={save}>Save scenario file</button>
      </header>
      <div className="lab-top">
        <Spread data={data} registry={registry} until={until} onUntil={setUntil} longest={scenario.duration - faultAt} />
        <table className="summary">
          <caption>{duration(scenario.duration)}, seed {scenario.seed}</caption>
          <thead>
            <tr>
              <th scope="col">Result</th>
              <th scope="col"><i style={{ background: HEALTHY }} />Healthy</th>
              <th scope="col"><i style={{ background: VARIANT }} />With fault</th>
            </tr>
          </thead>
          <tbody>
            {SUMMARY.map(([key, label, format]) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                <td>{format(data.baseline.summary[key]!)}</td>
                <td>{format(data.variant.summary[key]!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Order data={data} infos={infos} until={until} />
      <div className="lab-charts">
        {first.map(({ signal }) => <Pair key={signal} info={infos.get(signal)!} data={data} faultAt={faultAt} />)}
      </div>
    </section>
  );
}

function Order({ data, infos, until }: { data: Experiment; infos: Map<string, Signal>; until: number }) {
  if (!data.propagation.length) return <p>No reading left the healthy run.</p>;
  return (
    <details className="order">
      <summary>All {data.propagation.length} readings that changed, in order</summary>
      <table>
        <thead><tr><th scope="col">After the fault</th><th scope="col">Reading</th><th scope="col">Largest change</th></tr></thead>
        <tbody>
          {data.propagation.map((departure) => {
            const info = infos.get(departure.signal)!;
            return (
              <tr key={departure.signal} data-later={departure.time > until || undefined}>
                <td>{after(departure.time)}</td>
                <th scope="row"><Tag id={info.equipment} /> {info.name}</th>
                <td>{departure.change === null ? 'no data' : `${departure.change > 0 ? '+' : ''}${reading(departure.change, info)} ${info.unit}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

function Pair({ info, data, faultAt }: { info: Signal; data: Experiment; faultAt: number }) {
  const lines = useMemo(() => [
    { label: 'healthy', color: HEALTHY, values: data.baseline.values[info.id]! },
    { label: 'with fault', color: VARIANT, values: data.variant.values[info.id]! },
  ], [data, info]);
  const markers = useMemo(() => [{ x: faultAt, text: 'fault' }], [faultAt]);
  const rules = useMemo(() => ([['warning', info.high_warning], ['alarm', info.high_alarm], ['warning', info.low_warning], ['alarm', info.low_alarm]] as const)
    .flatMap(([level, value]) => (value === null ? [] : [{ level, value }])), [info]);
  const raised = data.variant.alarms.find((alarm) => alarm.signal === info.id && alarm.level !== 'normal');
  return (
    <figure>
      <figcaption>
        {info.equipment} {info.name.toLowerCase()}, {info.unit}
        {raised && <span className="hint"><StatusMark level={raised.level} />{raised.level} at {clock(raised.time)}</span>}
      </figcaption>
      <Chart x={data.t} lines={lines} height={150} markers={markers} rules={rules} sync="lab"
        label={`${info.id}, healthy run against the run with the fault`} />
    </figure>
  );
}
