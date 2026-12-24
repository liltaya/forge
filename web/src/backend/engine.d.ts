// Types of build/wasm/module/forge_engine.mjs, built from bindings/wasm_module.cpp.
import type { CellView, Registry } from '../types';

export interface AlarmChange {
  time: number;
  signal: number;
  level: number;
  previous: number;
  value: number;
  limit: number;
}

export interface Session {
  run(seconds: number): void;
  time(): number;
  takeSamples(): Float64Array[];
  view(): CellView;
  setControls(conveyor: number, pump: number, feed: number, hydraulic: boolean): void;
  inject(kind: string, target: string, severity: number, ramp: number): void;
  clearFault(kind: string, target: string): void;
  resetTrips(): void;
  replaceBearing(machine: string): void;
  waveform(machine: string, rate: number, count: number): Float64Array;
  snapshot(): Uint8Array;
  restore(state: Uint8Array): void;
  updateAlarms(time: number, values: Float64Array): AlarmChange[];
  alarmLevel(signal: number): number;
  delete(): void;
}

export interface Engine {
  registry(): Omit<Registry, 'couplings'>;
  Session: new (seed: number) => Session;
}

export default function create(options?: { locateFile: (name: string) => string }): Promise<Engine>;
