import type {
  Action, EnergyReport, Experiment, LiveEvent, Registry, Scenario, Series, SessionInfo, SpectrumData,
} from './types';

export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError('The simulation server does not answer. Start it with "forge serve".');
  }
  if (!response.ok) throw new ApiError(await explain(response));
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

export const api = {
  registry: () => request<Registry>('/api/registry'),
  run: (running: boolean) => post('/api/live/run', { running }),
  speed: (speed: number) => post('/api/live/speed', { speed }),
  step: (seconds: number) => post('/api/live/step', { seconds }),
  act: (action: Action) => post('/api/live/actions', action),
  reset: (body: { name: string; seed: number; warm: boolean; parameters: Record<string, number> }) =>
    post<{ session: number }>('/api/live/reset', body),
  spectrum: (machine: string) =>
    request<SpectrumData>(`/api/live/spectrum?machine=${encodeURIComponent(machine)}`),
  sessions: () => request<SessionInfo[]>('/api/sessions'),
  events: (session: number) => request<(LiveEvent & { id: number })[]>(`/api/sessions/${session}/events`),
  series: (session: number, signals: string[], start: number, end: number, points: number) =>
    request<Series[]>(
      `/api/sessions/${session}/series?${new URLSearchParams({
        signals: signals.join(','),
        start: String(Math.max(0, Math.floor(start))),
        end: String(Math.ceil(end)),
        max_points: String(points),
      })}`,
    ),
  energy: (session: number, interval: number) =>
    request<EnergyReport>(`/api/sessions/${session}/energy?interval=${interval}`),
  exportUrl: (session: number, format: 'csv' | 'json', signals: string[]) =>
    `/api/sessions/${session}/export.${format}?${new URLSearchParams({ signals: signals.join(',') })}`,
  experiment: (scenario: Scenario) => post<Experiment>('/api/experiments', scenario),
};
