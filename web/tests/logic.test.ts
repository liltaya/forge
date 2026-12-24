import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { amplitudeSpectrum } from '../src/backend/spectrum';
import { EXAMPLE_TARIFF, cost, parseTariff, ticks, timeTicks } from '../src/energy';
import { clock, reading } from '../src/format';
import { receive, useLive } from '../src/live';
import { parse } from '../src/route';
import { ARM, forward, solve } from '../src/scene/ik';
import { POSITION } from '../src/scene/layout';
import { activity, equipmentLevel, worst } from '../src/status';
import type { CellView, Frame, Registry } from '../src/types';

function frame(change: Partial<Frame> = {}): Frame {
  return {
    type: 'frame', session: 1, t: 0, running: true, speed: 1, full: false, problem: null, values: [1, null],
    alarms: {}, events: [], event_count: 0, cell: {} as Frame['cell'], ...change,
  };
}

describe('robot arm', () => {
  // The points both robots visit, from engine/src/plant.cpp.
  const visits: Record<'R-201' | 'R-202', number[][]> = {
    'R-201': [[4.2, 1.5, 0], [4.2, 0.98, 0], [5.2, 1.6, -1.3], [5.8, 1.12, -2.6]],
    'R-202': [[6.4, 1.6, -1.3], [5.8, 1.12, -2.6], [7.4, 1.5, 0], [7.4, 0.98, 0]],
  };

  it.each(Object.entries(visits))('%s reaches every tool point along its route', (id, points) => {
    const base = POSITION[id as 'R-201'];
    for (let i = 1; i < points.length; i++) {
      for (let k = 0; k <= 1; k += 0.05) {
        const tool = points[i]!.map((v, axis) => points[i - 1]![axis]! + (v - points[i - 1]![axis]!) * k);
        const pose = solve(base, tool);
        expect(pose.reachable, `${id} ${tool}`).toBe(true);
        forward(base, pose).forEach((v, axis) => expect(v).toBeCloseTo(tool[axis]!, 6));
      }
    }
  });

  it('reports a point outside the workspace', () => {
    const far = ARM.reach0 + ARM.upper + ARM.fore + ARM.tool + 0.1;
    expect(solve([0, 0, 0], [far, ARM.shoulder, 0]).reachable).toBe(false);
  });
});

describe('live frames', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    useLive.setState({
      frame: null, previous: null, readings: null, events: [], history: { t: [], values: [] }, registry: null,
    });
  });

  it('keeps events and notices when some were dropped', () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([
        { id: 1, t: 1, kind: 'action', data: {} }, { id: 2, t: 2, kind: 'alarm', data: {} },
        { id: 3, t: 3, kind: 'alarm', data: {} },
      ])),
    );
    receive(frame(), 0);
    receive(frame({ t: 1, event_count: 1, events: [{ t: 1, kind: 'action', data: {} }] }), 50);
    expect(useLive.getState().events).toHaveLength(1);
    expect(fetched).not.toHaveBeenCalled();

    // Two events happened but this frame carries only one.
    receive(frame({ t: 3, event_count: 3, events: [{ t: 3, kind: 'alarm', data: {} }] }), 100);
    return vi.advanceTimersByTimeAsync(1400).then(() => {
      expect(fetched).toHaveBeenCalledOnce();
      expect(useLive.getState().events).toHaveLength(3);
    });
  });

  it('shows an event once when the database was ahead of the socket', () => {
    const event = (t: number) => ({ t, kind: 'alarm' as const, data: {} });
    receive(frame(), 0);
    useLive.setState({ events: [event(1), event(2), event(3)] }); // as just fetched
    receive(frame({ t: 2, event_count: 2, events: [event(2)] }), 50);
    receive(frame({ t: 3, event_count: 3, events: [event(3)] }), 100);
    receive(frame({ t: 4, event_count: 4, events: [event(4)] }), 150);
    expect(useLive.getState().events.map((one) => one.t)).toEqual([1, 2, 3, 4]);
  });

  it('fills the trend lines again after a lost connection', async () => {
    const signals = [{ id: 'P-401.flow' }] as Registry['signals'];
    useLive.setState({ registry: { signals } as Registry });
    receive(frame({ t: 10 }), 0);
    const fetched = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([{ signal: 'P-401.flow', t: [9, 10, 11, 12], mean: [1, 2, 3, 4] }])),
    );
    receive(frame({ t: 13, values: [5] }), 50, true);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetched).toHaveBeenCalledOnce();
    expect(useLive.getState().history).toEqual({ t: [9, 10, 11, 12, 13], values: [[1], [2], [3], [4], [5]] });
  });

  it('starts over when the session changes', () => {
    receive(frame({ t: 100 }), 0);
    receive(frame({ session: 2, t: 0 }), 50);
    const { previous, history } = useLive.getState();
    expect(previous).toBeNull();
    expect(history.t).toEqual([0]);
  });

  it('records history once per simulated second, whatever the frame rate', () => {
    for (let i = 0; i <= 100; i++) receive(frame({ t: i / 20 }), i * 50);
    expect(useLive.getState().history.t).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('updates the numbers less often than the scene', () => {
    const shown = () => [useLive.getState().frame?.speed, useLive.getState().readings?.speed];
    receive(frame({ speed: 1 }), 1000);
    receive(frame({ speed: 2 }), 1050);
    expect(shown()).toEqual([2, 1]);
    receive(frame({ speed: 3 }), 1250);
    expect(shown()).toEqual([3, 3]);
  });
});

describe('text', () => {
  it('shows a missing reading as missing, not as zero', () => {
    expect(reading(null, { resolution: 0.1 })).toBe('no data');
    expect(reading(-0.04, { resolution: 0.1 })).toBe('0.0');
    expect(reading(121.04, { resolution: 0.1 })).toBe('121.0');
    expect(reading(360, { resolution: 1 })).toBe('360');
  });

  it('formats simulated time', () => {
    expect(clock(59.9)).toBe('0:59');
    expect(clock(3725)).toBe('1:02:05');
  });

  it('falls back to the overview for unknown addresses', () => {
    expect(parse('#/inspect/PR-301')).toEqual({ screen: 'inspect', equipment: 'PR-301' });
    expect(parse('#/nonsense').screen).toBe('overview');
    expect(parse('#/inspect/%E0%A4%A').screen).toBe('inspect');
  });
});

describe('state of a machine', () => {
  it('is its worst signal and ignores other machines', () => {
    const f = frame({ alarms: { 'P-401.flow': 'warning', 'P-401.vibration': 'alarm', 'T-401.temp': 'warning' } });
    expect(equipmentLevel(f, 'P-401')).toBe('alarm');
    expect(equipmentLevel(f, 'CV-101')).toBe('normal');
    expect(worst(['missing', 'warning'])).toBe('warning');
  });
});

describe('press', () => {
  const registry = { machines: [] } as unknown as Registry;
  const shown = (change: Partial<CellView>) =>
    activity(
      frame({ cell: { machines: [], billets: [], robots: [{ phase: 'waiting' }], press: 'open_empty', press_hold: false, ...change } as unknown as CellView }),
      'PR-301', registry,
    );
  const loaded = [{ place: 'press' }] as CellView['billets'];

  it('says what it is waiting for', () => {
    expect(shown({})).toBe('open, empty');
    expect(shown({ press: 'dwell', billets: loaded })).toBe('dwell');
    expect(shown({ press: 'open_done', billets: loaded })).toBe('open, full');
    expect(shown({ billets: loaded, robots: [{ phase: 'clearing' }] as CellView['robots'] })).toBe('being loaded');
    expect(shown({ billets: loaded })).toBe('waiting for pressure');
    expect(shown({ billets: loaded, press_hold: true })).toBe('held, too hot');
  });
});

describe('spectrum of the browser demo', () => {
  const rate = 12800;
  const n = 8192;
  const wave = (f: (t: number) => number) => Float64Array.from({ length: n }, (_, i) => f(i / rate));

  it('reads a sine as its RMS value on the right line', () => {
    const line = 40;
    const frequency = (line * rate) / n;
    const { amplitude, frequency: axis } = amplitudeSpectrum(
      wave((t) => 5 + 3 * Math.sin(2 * Math.PI * frequency * t)), rate,
    );
    expect(axis[line]).toBeCloseTo(frequency, 9);
    expect(amplitude[line]).toBeCloseTo(3 / Math.SQRT2, 9);
    expect(amplitude[0]).toBeLessThan(1e-9);
    expect(amplitude.indexOf(Math.max(...amplitude))).toBe(line);
  });

  it('keeps the total power, with the factor 1.5 of the Hann window', () => {
    const { amplitude } = amplitudeSpectrum(
      wave((t) => Math.sin(2 * Math.PI * 101.3 * t) + 0.5 * Math.sin(2 * Math.PI * 977.7 * t)), rate,
    );
    const power = amplitude.reduce((sum, a) => sum + a * a, 0) / 1.5;
    expect(power).toBeCloseTo(0.5 + 0.125, 3);
  });

  it('refuses lengths the transform cannot handle', () => {
    expect(() => amplitudeSpectrum(new Float64Array(1000), rate)).toThrow('power of two');
  });
});

describe('energy', () => {
  it('prices energy, parts and the peak separately', () => {
    const report = { energy_kwh: 12, parts: 400, peak_kw: 9.5 };
    expect(cost(report, { energyPrice: 0.1, demandPrice: 12 })).toEqual({
      energy: expect.closeTo(1.2), perPart: expect.closeTo(0.003), demandPerMonth: expect.closeTo(114),
    });
  });

  it('does not invent a price for what was not measured', () => {
    const none = cost({ energy_kwh: 0.2, parts: 0, peak_kw: null }, EXAMPLE_TARIFF);
    expect(none.perPart).toBeNull();
    expect(none.demandPerMonth).toBeNull();
  });

  it('keeps a stored tariff only if it is one', () => {
    expect(parseTariff('{"energyPrice":0.14,"demandPrice":0}')).toEqual({ energyPrice: 0.14, demandPrice: 0 });
    for (const bad of [null, '', 'x', '{}', '{"energyPrice":-1,"demandPrice":3}', '{"energyPrice":"1","demandPrice":3}']) {
      expect(parseTariff(bad)).toEqual(EXAMPLE_TARIFF);
    }
  });

  it('draws axes with round numbers that cover the data', () => {
    expect(ticks(9.9)).toEqual([0, 2, 4, 6, 8, 10]);
    expect(ticks(17.2)).toEqual([0, 5, 10, 15, 20]);
    expect(ticks(0.31)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(ticks(0)).toEqual([0, 1]);
    expect(timeTicks(0, 4865)).toEqual([0, 900, 1800, 2700, 3600, 4500]);
    expect(timeTicks(0, 130)).toEqual([0, 60, 120]);
    expect(timeTicks(0, 86400).at(-1)).toBe(86400);
  });
});

describe('requirement R1', () => {
  it('has no random numbers in the interface', () => {
    const files = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]);
    const offenders = files('src').filter((file) => /Math\.random|crypto\.getRandom/.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
