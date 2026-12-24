import type { Frame, Level, Registry } from './types';

const RANK: Record<Level, number> = { normal: 0, missing: 1, warning: 2, alarm: 3 };

export function worst(levels: Iterable<Level>): Level {
  let result: Level = 'normal';
  for (const level of levels) if (RANK[level] > RANK[result]) result = level;
  return result;
}

export function equipmentLevel(frame: Frame | null, equipment: string): Level {
  if (!frame) return 'normal';
  return worst(
    Object.entries(frame.alarms)
      .filter(([signal]) => signal.startsWith(`${equipment}.`))
      .map(([, level]) => level),
  );
}

/** One or two words for what a machine is doing. */
export function activity(frame: Frame, equipment: string, registry: Registry): string {
  const { cell } = frame;
  const motor = registry.machines.find((machine) => machine.equipment === equipment);
  const view = cell.machines.find((machine) => machine.id === motor?.id);
  if (view?.tripped) return 'tripped';
  switch (equipment) {
    case 'R-201': return cell.robots[0]?.phase ?? '';
    case 'R-202': return cell.robots[1]?.phase ?? '';
    case 'PR-301': return cell.press_hold ? 'held, too hot' : cell.press.replace('_', ', ').replace('done', 'full');
    case 'HPU-301': return !cell.controls.hydraulic_enabled ? 'off' : cell.pump_loaded ? 'charging' : 'idling';
    case 'CT-401': return cell.fan_speed > 0.01 ? 'running' : 'stopped';
    case 'T-401': return '';
    default: return view && view.speed > 1 ? 'running' : 'stopped';
  }
}
