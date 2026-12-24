import type { ActiveFault, Level, LiveEvent, Registry, Signal } from './types';

export function decimals(resolution: number): number {
  return Math.max(0, Math.min(4, Math.round(-Math.log10(resolution))));
}

export function reading(value: number | null | undefined, signal: Pick<Signal, 'resolution'>): string {
  if (value === null || value === undefined) return 'no data';
  // Avoid "-0.0".
  const text = value.toFixed(decimals(signal.resolution));
  return Number(text) === 0 ? text.replace('-', '') : text;
}

/** Seconds as h:mm:ss, or m:ss under an hour. */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function duration(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)}\u00a0s`;
  if (seconds < 5400) return `${Math.round(seconds / 60)}\u00a0min`;
  return `${(seconds / 3600).toFixed(1)}\u00a0h`;
}

/** Time since a fault. The comparison averages over a minute and resolves no less. */
export function after(seconds: number): string {
  return seconds < 60 ? 'within 1\u00a0min' : `after ${duration(seconds)}`;
}

const LEVEL_TEXT: Record<Level, string> = {
  normal: 'back to normal',
  warning: 'warning',
  alarm: 'alarm',
  missing: 'no data',
};

/** What an event says in the timeline and to screen readers. */
export function describe(event: LiveEvent, registry: Registry): { text: string; level: Level } {
  const data = event.data as Record<string, string | number | null>;
  if (event.kind === 'alarm') {
    const signal = registry.signals.find((one) => one.id === data.signal);
    const level = data.level as Level;
    const name = signal ? `${signal.equipment} ${signal.name.toLowerCase()}` : String(data.signal);
    const value =
      signal && typeof data.value === 'number' ? ` ${reading(data.value, signal)} ${signal.unit}` : '';
    return { text: `${name}: ${LEVEL_TEXT[level]}${value && `,${value}`}`, level };
  }
  const fault = registry.faults.find((one) => one.id === data.kind);
  const where = data.target ? ` on ${data.target}` : '';
  switch (data.type) {
    case 'fault':
      return { text: `Fault injected: ${fault?.name.toLowerCase()}${where}`, level: 'normal' };
    case 'clear_fault':
      return { text: `Fault cleared: ${fault?.name.toLowerCase()}${where}`, level: 'normal' };
    case 'reset_trips':
      return { text: 'Motor trips reset', level: 'normal' };
    case 'replace_bearing':
      return { text: `Bearing replaced on ${data.machine}`, level: 'normal' };
    default: {
      const names: Record<string, string> = {
        conveyor_speed: 'belt speed',
        pump_speed: 'pump speed',
        feed_interval: 'feed interval',
        hydraulic_enabled: 'hydraulics',
      };
      const changes = Object.entries(data)
        .filter(([key, value]) => key in names && value !== null)
        .map(([key, value]) =>
          key.endsWith('_speed')
            ? `${names[key]} ${Math.round(Number(value) * 100)} %`
            : key === 'feed_interval' ? `${names[key]} ${value} s` : `${names[key]} ${value ? 'on' : 'off'}`,
        );
      return { text: `Set point: ${changes.join(', ')}`, level: 'normal' };
    }
  }
}

export function faultLabel(fault: ActiveFault, registry: Registry): string {
  const name = registry.faults.find((one) => one.id === fault.kind)?.name ?? fault.kind;
  return fault.target ? `${name}, ${fault.target}` : name;
}
