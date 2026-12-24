// The simulation of the browser demo. It does what forge/live.py and forge/store.py do,
// for one session and in memory. Runs as a Web Worker, so it never blocks drawing.
import create from '@engine/forge_engine.mjs';
import type { Engine, Session } from '@engine/forge_engine.mjs';
import wasm from '@engine/forge_engine.wasm?url';
import warmState from '@engine/warm_state.bin?url';
import type { Action, Frame, Level, LiveEvent, Registry, Series } from '../types';
import { amplitudeSpectrum } from './spectrum';

const STEP = 0.002; // s
const TICK = 50; // ms between frames
const BUDGET = 40; // ms of a tick spent simulating; beyond it the run falls behind
const SLICE = 0.5; // s of simulated time between looks at the clock
const MAX_DURATION = 86400; // s
const WIDTHS = [1, 10, 60, 300]; // s, as in forge/store.py
const LEVELS: Level[] = ['normal', 'warning', 'alarm', 'missing'];
const SPECTRUM = { rate: 12800, count: 8192 };

const finite = (value: number) => (Number.isFinite(value) ? value : null);

class Live {
  visible = true;
  private running = true;
  private speed = 1;
  private id = 0;
  private session!: Session;
  private origin = 0;
  private owed = 0; // s of simulated time shorter than one step
  private latest: Float64Array = new Float64Array();
  private rows: Float64Array[] = []; // one per simulated second, time first
  private events: LiveEvent[] = [];
  private fresh: LiveEvent[] = [];
  private last = performance.now();

  constructor(private engine: Engine, private registry: Registry, private warm: Uint8Array) {
    this.reset();
    setInterval(() => this.tick(), TICK);
  }

  private get time(): number {
    // The subtraction leaves a representation error far below one step.
    return Math.round((this.session.time() - this.origin) * 1e6) / 1e6;
  }

  reset(): void {
    this.session?.delete();
    this.session = new this.engine.Session(1);
    this.session.restore(this.warm);
    this.origin = this.session.time();
    this.id += 1;
    this.owed = 0;
    this.rows = [];
    this.events = [];
    this.fresh = [];
    this.advance(0.1);
    this.publish();
  }

  private advance(seconds: number): void {
    this.session.run(seconds);
    for (const row of this.session.takeSamples()) {
      row[0] = Math.round((row[0]! - this.origin) * 1e6) / 1e6;
      this.latest = row;
      if (Math.abs(row[0] - Math.round(row[0])) > STEP / 2) continue;
      row[0] = Math.round(row[0]);
      this.rows.push(row);
      for (const change of this.session.updateAlarms(row[0], row.subarray(1))) {
        this.record({
          t: change.time, kind: 'alarm',
          data: {
            signal: this.registry.signals[change.signal]!.id, level: LEVELS[change.level]!,
            previous: LEVELS[change.previous]!, value: finite(change.value), limit: finite(change.limit),
          },
        });
      }
    }
  }

  act(action: Action): void {
    const { session } = this;
    if (action.type === 'controls') {
      const c = { ...session.view().controls, ...action };
      session.setControls(c.conveyor_speed, c.pump_speed, c.feed_interval, c.hydraulic_enabled);
    } else if (action.type === 'fault') {
      session.inject(action.kind, action.target, action.severity, action.ramp);
    } else if (action.type === 'clear_fault') {
      session.clearFault(action.kind, action.target);
    } else if (action.type === 'reset_trips') {
      session.resetTrips();
    } else {
      session.replaceBearing(action.machine);
    }
    this.record({ t: this.time, kind: 'action', data: { ...action } });
    this.publish();
  }

  spectrum(machine: string) {
    const wave = this.session.waveform(machine, SPECTRUM.rate, SPECTRUM.count).map((v) => 1000 * v);
    return { machine, ...amplitudeSpectrum(wave, SPECTRUM.rate) };
  }

  /** Smallest, mean and largest reading per bucket, at the finest width that fits. */
  series(signals: string[], start: number, end: number, points: number): Series[] {
    const from = Math.max(0, Math.floor(start));
    const to = Math.ceil(end);
    const width = WIDTHS.find((one) => (to - from) / one <= points) ?? WIDTHS.at(-1)!;
    const first = from - (from % width);
    const rows = this.rows.filter((row) => row[0]! >= first && row[0]! <= to);
    return signals.map((id) => {
      const column = this.registry.signals.findIndex((signal) => signal.id === id) + 1;
      const out: Series = {
        signal: id, unit: this.registry.signals[column - 1]!.unit, width, t: [], minimum: [], mean: [], maximum: [],
      };
      for (let i = 0; i < rows.length;) {
        const t = rows[i]![0]! - (rows[i]![0]! % width);
        const values: number[] = [];
        for (; i < rows.length && rows[i]![0]! < t + width; i += 1) {
          if (Number.isFinite(rows[i]![column]!)) values.push(rows[i]![column]!);
        }
        out.t.push(t);
        out.minimum.push(values.length ? Math.min(...values) : null);
        out.mean.push(values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
        out.maximum.push(values.length ? Math.max(...values) : null);
      }
      return out;
    });
  }

  allEvents(): LiveEvent[] {
    return this.events;
  }

  run(running: boolean): void {
    this.running = running;
    this.publish();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.publish();
  }

  step(seconds: number): void {
    if (this.time >= MAX_DURATION) throw new Error('The session is full, start a new one');
    this.advance(seconds);
    this.publish();
  }

  private publish(): void {
    const frame = this.frame(this.fresh);
    this.fresh = [];
    postMessage({ frame });
  }

  private record(event: LiveEvent): void {
    this.events.push(event);
    this.fresh.push(event);
  }

  private tick(): void {
    const now = performance.now();
    const elapsed = Math.min(now - this.last, 4 * TICK) / 1000; // no catching up after a stall
    this.last = now;
    if (!this.running || !this.visible) return;
    this.owed += this.speed * elapsed;
    while (this.owed >= STEP) {
      const seconds = Math.min(this.owed, SLICE);
      const steps = Math.floor(seconds / STEP + 1e-6);
      this.advance(steps * STEP);
      this.owed -= steps * STEP;
      if (performance.now() - now > BUDGET) this.owed = 0;
    }
    if (this.time >= MAX_DURATION) this.running = false;
    this.publish();
  }

  private frame(events: LiveEvent[]): Frame {
    const alarms: Record<string, Level> = {};
    this.registry.signals.forEach((signal, i) => {
      const level = this.session.alarmLevel(i);
      if (level) alarms[signal.id] = LEVELS[level]!;
    });
    const cell = this.session.view();
    for (const fault of cell.faults) fault.start -= this.origin;
    return {
      type: 'frame', session: this.id, t: this.time, running: this.running,
      speed: this.speed, full: this.time >= MAX_DURATION, problem: null,
      values: Array.from(this.latest.subarray(1), finite), alarms, events,
      event_count: this.events.length, cell,
    };
  }
}

const live: Promise<Live> = Promise.all([
  create({ locateFile: () => wasm }),
  fetch(warmState).then(async (response) => {
    if (!response.ok) throw new Error('The start state could not be loaded');
    return new Uint8Array(await response.arrayBuffer());
  }),
]).then(([engine, warm]) => {
  const registry = { ...engine.registry(), couplings: [] };
  postMessage({ registry });
  return new Live(engine, registry, warm);
});

const handlers = {
  run: (run: Live, running: boolean) => run.run(running),
  speed: (run: Live, speed: number) => run.setSpeed(speed),
  step: (run: Live, seconds: number) => run.step(seconds),
  act: (run: Live, action: Action) => run.act(action),
  reset: (run: Live) => run.reset(),
  visible: (run: Live, visible: boolean) => { run.visible = visible; },
  spectrum: (run: Live, machine: string) => run.spectrum(machine),
  events: (run: Live) => run.allEvents(),
  series: (run: Live, signals: string[], start: number, end: number, points: number) =>
    run.series(signals, start, end, points),
};

/** What the page can ask for, by name. */
export type Calls = {
  [K in keyof typeof handlers]: (typeof handlers)[K] extends (run: Live, ...args: infer A) => infer R
    ? (...args: A) => R : never;
};

interface Request {
  id: number;
  name: keyof typeof handlers;
  args: unknown[];
}

addEventListener('message', async ({ data }: MessageEvent<Request>) => {
  try {
    const handler = handlers[data.name] as (run: Live, ...args: unknown[]) => unknown;
    postMessage({ id: data.id, result: handler(await live, ...data.args) });
  } catch (reason) {
    postMessage({ id: data.id, error: reason instanceof Error ? reason.message : String(reason) });
  }
});
