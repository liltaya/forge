// Connection to the running simulation. The socket carries the newest state; events
// and history that a dropped frame or a lost connection skipped come from the
// database.
import { create } from 'zustand';
import { api } from './api';
import type { Frame, LiveEvent, Registry, Signal } from './types';

type Status = 'connecting' | 'open' | 'lost';

const HISTORY = 600; // points kept for the small trend lines
const HISTORY_STEP = 1; // s of simulated time between them
const READING_PERIOD = 200; // ms between updates of the numbers on screen

interface LiveState {
  status: Status;
  registry: Registry | null;
  signals: Map<string, { index: number; info: Signal }>;
  // `frame` changes twenty times a second and drives the 3D scene. `readings` is the
  // same frame at a rate people can read, and is what panels subscribe to.
  frame: Frame | null;
  previous: Frame | null;
  receivedAt: number;
  interval: number;
  readings: Frame | null;
  events: LiveEvent[];
  history: { t: number[]; values: (number | null)[][] };
}

export const useLive = create<LiveState>(() => ({
  status: 'connecting',
  registry: null,
  signals: new Map(),
  frame: null,
  previous: null,
  receivedAt: 0,
  interval: 50,
  readings: null,
  events: [],
  history: { t: [], values: [] },
}));

const { getState: get, setState: set } = useLive;

let lastReading = 0;
let refetch = 0;

/** Takes a frame. `resumed` marks the first one after a lost connection. */
export function receive(frame: Frame, now: number, resumed = false): void {
  const state = get();
  const fresh = state.frame?.session !== frame.session;
  const switched = state.frame?.running !== frame.running;

  set({
    frame,
    previous: fresh ? null : state.frame,
    receivedAt: now,
    interval: Math.min(Math.max(now - state.receivedAt, 16), 250),
  });

  if (fresh) set({ events: [] });
  if (fresh || resumed) {
    set({ history: { t: [], values: [] } });
    void loadHistory(frame);
  }
  // The database can be ahead of the socket, so only events that the count says are
  // missing are added. Too few afterwards means a frame with events was dropped.
  const missing = frame.event_count - get().events.length;
  if (missing > 0 && frame.events.length) set({ events: [...get().events, ...frame.events.slice(-missing)] });
  if (get().events.length < frame.event_count) loadEvents(frame.session);

  const { history } = get();
  const last = history.t.at(-1) ?? -Infinity;
  if (frame.t - last >= HISTORY_STEP) {
    set({
      history: {
        t: [...history.t.slice(1 - HISTORY), frame.t],
        values: [...history.values.slice(1 - HISTORY), frame.values],
      },
    });
  }

  if (fresh || switched || !frame.running || now - lastReading >= READING_PERIOD) {
    lastReading = now;
    set({ readings: frame });
  }
}

// The server writes events once a second, so wait for them to land first.
function loadEvents(session: number): void {
  if (refetch) return;
  refetch = window.setTimeout(async () => {
    refetch = 0;
    const events = await api.events(session).catch(() => null);
    if (events && get().frame?.session === session) set({ events });
  }, 1300);
}

async function loadHistory(frame: Frame): Promise<void> {
  const { registry } = get();
  if (!registry || frame.t < 5) return;
  const names = registry.signals.map((signal) => signal.id);
  const series = await api
    .series(frame.session, names, frame.t - HISTORY, frame.t, HISTORY + 10)
    .catch(() => null);
  const current = get();
  if (!series?.[0] || current.frame?.session !== frame.session) return;
  const first = current.history.t[0] ?? Infinity;
  const times = series[0].t.filter((t) => t < first);
  const values = times.map((_, row) => series.map((one) => one.mean[row] ?? null));
  set({
    history: {
      t: [...times, ...current.history.t].slice(-HISTORY),
      values: [...values, ...current.history.values].slice(-HISTORY),
    },
  });
}

export function connect(): () => void {
  let socket: WebSocket | null = null;
  let timer = 0;
  let delay = 500;
  let closed = false;

  const open = async () => {
    if (closed) return;
    try {
      if (!get().registry) {
        const registry = await api.registry();
        const signals = new Map(registry.signals.map((info, index) => [info.id, { index, info }]));
        set({ registry, signals });
      }
    } catch {
      retry();
      return;
    }
    if (closed) return;
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    socket = new WebSocket(`${scheme}://${location.host}/api/live/stream`);
    socket.onmessage = (message) => {
      delay = 500;
      const resumed = get().status === 'lost';
      if (get().status !== 'open') set({ status: 'open' });
      receive(JSON.parse(message.data as string) as Frame, performance.now(), resumed);
    };
    socket.onclose = retry;
  };

  const retry = () => {
    if (closed) return;
    set({ status: get().frame ? 'lost' : 'connecting' });
    window.clearTimeout(timer);
    timer = window.setTimeout(open, delay);
    delay = Math.min(delay * 2, 8000);
  };

  void open();
  return () => {
    closed = true;
    window.clearTimeout(timer);
    socket?.close();
  };
}

/** Newest reading of a signal: a number, null when it is missing. */
export function useReading(id: string): number | null {
  return useLive((state) => {
    const entry = state.signals.get(id);
    return entry ? (state.readings?.values[entry.index] ?? null) : null;
  });
}

export function useSignal(id: string): Signal | undefined {
  return useLive((state) => state.signals.get(id)?.info);
}
