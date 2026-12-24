// Shapes sent by the API. Field names match the Python side.

export type Level = 'normal' | 'warning' | 'alarm' | 'missing';

export interface Signal {
  id: string;
  equipment: string;
  name: string;
  unit: string;
  noise: number;
  resolution: number;
  low_alarm: number | null;
  low_warning: number | null;
  high_warning: number | null;
  high_alarm: number | null;
  physical: boolean;
}

export interface FaultType {
  id: string;
  name: string;
  target: 'none' | 'machine' | 'signal' | 'equipment';
  mechanism: string;
}

export interface Parameter {
  id: string;
  unit: string;
  value: number;
  low: number;
  high: number;
}

export interface Machine {
  id: string;
  equipment: string;
  name: string;
  rated_power: number;
  rated_speed: number;
  rated_current: number;
  rated_loss: number;
  trip_temperature: number;
  rating_life_hours: number;
  outer_race_ratio: number;
}

export interface Registry {
  engine: string;
  signals: Signal[];
  equipment: { id: string; name: string }[];
  machines: Machine[];
  faults: FaultType[];
  parameters: Parameter[];
  couplings: { source: string; target: string; medium: string }[];
  max_speed: number;
}

export interface MachineView {
  id: string;
  speed: number;
  torque: number;
  winding_temp: number;
  frame_temp: number;
  damage: number;
  loss: number;
  tripped: boolean;
}

export type Place = 'infeed' | 'robot_1' | 'press' | 'robot_2' | 'outfeed';

export interface BilletView {
  n: number;
  place: Place;
  x: number;
  temp: number;
  forged: boolean;
}

export interface RobotView {
  phase: string;
  tool: [number, number, number];
  power: number;
}

export interface ActiveFault {
  kind: string;
  target: string;
  severity: number;
  start: number;
  ramp: number;
  level: number;
}

export interface Controls {
  conveyor_speed: number;
  pump_speed: number;
  feed_interval: number;
  hydraulic_enabled: boolean;
}

export interface CellView {
  machines: MachineView[];
  billets: BilletView[];
  robots: RobotView[];
  faults: ActiveFault[];
  heat: { die: number; oil_cooler: number; jacket: number; pump: number; cooler: number };
  press: string;
  press_hold: boolean;
  pump_loaded: boolean;
  belt_speed: number;
  fan_speed: number;
  npsh_margin: number;
  cavitation: number;
  parts_done: number;
  parts_fed: number;
  feeds_blocked: number;
  energy_residual: number;
  controls: Controls;
  energy: Record<string, number>;
}

export interface LiveEvent {
  t: number;
  kind: 'action' | 'alarm';
  data: Record<string, unknown>;
}

export interface Frame {
  type: 'frame';
  seq: number;
  session: number;
  t: number;
  running: boolean;
  speed: number;
  full: boolean;
  lag: number;
  values: (number | null)[];
  alarms: Record<string, Level>;
  events: LiveEvent[];
  event_count: number;
  dropped?: number;
  cell: CellView;
}

export interface Series {
  signal: string;
  unit: string;
  width: number;
  t: number[];
  minimum: (number | null)[];
  mean: (number | null)[];
  maximum: (number | null)[];
}

export interface SessionInfo {
  id: number;
  name: string;
  created_at: string;
  seed: number;
  warm: boolean;
  parameters: Record<string, number>;
  duration: number;
  raw_kept: boolean;
}

export interface EnergyInterval {
  start: number;
  end: number;
  energy_kwh: number;
  demand_kw: number;
  parts: number;
  complete: boolean;
}

/** Differences of the engine's energy counters. See forge/energy.py. */
export interface EnergyReport {
  start: number;
  end: number;
  interval: number;
  energy_kwh: number;
  consumers: Record<string, number>;
  parts: number;
  energy_per_part_wh: number | null;
  average_kw: number | null;
  peak_kw: number | null;
  peak_start: number | null;
  load_factor: number | null;
  balance: Record<string, number>;
  intervals: EnergyInterval[];
}

export type Action =
  | ({ type: 'controls' } & Partial<Controls>)
  | { type: 'fault'; kind: string; target: string; severity: number; ramp: number }
  | { type: 'clear_fault'; kind: string; target: string }
  | { type: 'reset_trips' }
  | { type: 'replace_bearing'; machine: string };

export interface Scenario {
  name: string;
  seed: number;
  duration: number;
  parameters: Record<string, number>;
  actions: { at: number; action: Action }[];
}

export interface RunResult {
  summary: Record<string, number>;
  alarms: { time: number; signal: string; level: Level; value: number | null }[];
  values: Record<string, (number | null)[]>;
}

export interface Departure {
  signal: string;
  equipment: string;
  time: number;
  change: number | null;
  threshold: number;
}

export interface Experiment {
  t: number[];
  baseline: RunResult;
  variant: RunResult;
  propagation: Departure[];
}

export interface SpectrumData {
  machine: string;
  sample_rate: number;
  waveform: number[];
  frequency: number[];
  amplitude: number[];
}
