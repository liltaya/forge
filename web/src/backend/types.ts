import type { Screen } from '../route';
import type {
  Action, EnergyReport, Experiment, Frame, LiveEvent, Registry, Scenario, Series, SessionInfo, SpectrumData,
} from '../types';

export interface StreamHandlers {
  frame: (frame: Frame) => void;
  closed: () => void;
}

/**
 * Where the simulation runs. The build picks one implementation for `@backend`:
 * `server.ts` talks to the Python service, `browser.ts` runs the engine as WebAssembly.
 */
export interface Backend {
  /** Screens this backend can fill. */
  screens: readonly Screen[];
  /** Shown in the top bar when the simulation does not run in the local service. */
  notice: { text: string; href: string } | null;

  registry: () => Promise<Registry>;
  /** Pushes frames until the returned function is called. */
  stream: (handlers: StreamHandlers) => () => void;

  run: (running: boolean) => Promise<void>;
  speed: (speed: number) => Promise<void>;
  step: (seconds: number) => Promise<void>;
  act: (action: Action) => Promise<void>;
  /** Starts a new warm session with seed 1. */
  reset: () => Promise<void>;
  spectrum: (machine: string) => Promise<SpectrumData>;

  sessions: () => Promise<SessionInfo[]>;
  events: (session: number) => Promise<LiveEvent[]>;
  series: (session: number, signals: string[], start: number, end: number, points: number) => Promise<Series[]>;
  exportUrl: ((session: number, format: 'csv' | 'json', signals: string[]) => string) | null;
  energy: (session: number, interval: number) => Promise<EnergyReport>;
  experiment: (scenario: Scenario) => Promise<Experiment>;
}
