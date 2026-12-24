// Demo backend for a static site: the engine runs as WebAssembly in a Web Worker. Energy
// reports and twin runs need the Python service.
import type { Frame, Registry } from '../types';
import type { Backend, StreamHandlers } from './types';
import type { Calls } from './worker';

type Reply = { registry: Registry } | { frame: Frame } | { id: number; result?: unknown; error?: string };

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, { resolve: (value: never) => void; reject: (reason: Error) => void }>();
let nextId = 0;
let newest: Frame | null = null;
let listener: StreamHandlers | null = null;

let announce: (registry: Registry) => void;
const registry = new Promise<Registry>((resolve) => { announce = resolve; });

worker.addEventListener('message', ({ data }: MessageEvent<Reply>) => {
  if ('frame' in data) {
    newest = data.frame;
    listener?.frame(newest);
  } else if ('registry' in data) {
    announce(data.registry);
  } else {
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) call?.reject(new Error(data.error));
    else call?.resolve(data.result as never);
  }
});

function call<K extends keyof Calls>(name: K, ...args: Parameters<Calls[K]>): Promise<ReturnType<Calls[K]>> {
  return new Promise((resolve, reject) => {
    nextId += 1;
    waiting.set(nextId, { resolve, reject });
    worker.postMessage({ id: nextId, name, args });
  });
}

document.addEventListener('visibilitychange', () => { void call('visible', !document.hidden); });

const unavailable = () => Promise.reject(new Error('This needs the local service'));

export const api: Backend = {
  screens: ['overview', 'inspect', 'telemetry'],
  notice: { text: 'Browser demo, full version on GitHub', href: 'https://github.com/liltaya/forge' },
  registry: () => registry,
  stream: (handlers) => {
    listener = handlers;
    if (newest) handlers.frame(newest);
    return () => { if (listener === handlers) listener = null; };
  },
  run: (running) => call('run', running),
  speed: (speed) => call('speed', speed),
  step: (seconds) => call('step', seconds),
  act: (action) => call('act', action),
  reset: () => call('reset'),
  spectrum: (machine) => call('spectrum', machine),
  sessions: async () => [],
  events: () => call('events'),
  series: (_, signals, start, end, points) => call('series', signals, start, end, points),
  exportUrl: null,
  energy: unavailable,
  experiment: unavailable,
};
