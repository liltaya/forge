// The Python service: REST for commands and history, a WebSocket for the newest frame.
import type { Frame } from '../types';
import type { Backend, StreamHandlers } from './types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new Error('The simulation server does not answer. Start it with "forge serve".');
  }
  if (!response.ok) throw new Error(await explain(response));
  return (response.status === 204 ? undefined : await response.json()) as T;
}

// FastAPI sends either a string or a list of field errors.
async function explain(response: Response): Promise<string> {
  const body = await response.json().catch(() => null);
  const detail = body?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item: { loc: unknown[]; msg: string }) => `${item.loc.slice(1).join('.')}: ${item.msg}`)
      .join('. ');
  }
  return `Request failed with status ${response.status}`;
}

const post = <T = void>(path: string, body: unknown) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

function stream({ frame, closed }: StreamHandlers): () => void {
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${scheme}://${location.host}/api/live/stream`);
  socket.onmessage = (message) => frame(JSON.parse(message.data as string) as Frame);
  socket.onclose = closed;
  return () => {
    socket.onclose = null;
    socket.close();
  };
}

export const api: Backend = {
  screens: ['overview', 'inspect', 'telemetry', 'energy', 'lab'],
  notice: null,
  registry: () => request('/api/registry'),
  stream,
  run: (running) => post('/api/live/run', { running }),
  speed: (speed) => post('/api/live/speed', { speed }),
  step: (seconds) => post('/api/live/step', { seconds }),
  act: (action) => post('/api/live/actions', action),
  reset: async () => { await post('/api/live/reset', { name: 'Live session', seed: 1, warm: true, parameters: {} }); },
  spectrum: (machine) => request(`/api/live/spectrum?machine=${encodeURIComponent(machine)}`),
  sessions: () => request('/api/sessions'),
  events: (session) => request(`/api/sessions/${session}/events`),
  series: (session, signals, start, end, points) =>
    request(
      `/api/sessions/${session}/series?${new URLSearchParams({
        signals: signals.join(','),
        start: String(Math.max(0, Math.floor(start))),
        end: String(Math.ceil(end)),
        max_points: String(points),
      })}`,
    ),
  exportUrl: (session, format, signals) =>
    `/api/sessions/${session}/export.${format}?${new URLSearchParams({ signals: signals.join(',') })}`,
  energy: (session, interval) => request(`/api/sessions/${session}/energy?interval=${interval}`),
  experiment: (scenario) => post('/api/experiments', scenario),
};
