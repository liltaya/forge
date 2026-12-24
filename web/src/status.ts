import type { CellView, Frame, Level, Registry } from './types';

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

function press(cell: CellView): string {
  if (cell.press_hold) return 'held, too hot';
  if (cell.press === 'open_done') return 'open, full';
  if (cell.press !== 'open_empty') return cell.press;
  if (!cell.billets.some((billet) => billet.place === 'press')) return 'open, empty';
  // Loaded, and neither held nor closing: the robot is still inside or pressure is low.
  const inside = ['releasing', 'clearing'].includes(cell.robots[0]?.phase ?? '');
  return inside ? 'being loaded' : 'waiting for pressure';
}

/** A few words for what a machine is doing. */
export function activity(frame: Frame, equipment: string, registry: Registry): string {
  const { cell } = frame;
  const motor = registry.machines.find((machine) => machine.equipment === equipment);
  const view = cell.machines.find((machine) => machine.id === motor?.id);
  if (view?.tripped) return 'tripped';
  switch (equipment) {
    case 'R-201': return cell.robots[0]?.phase ?? '';
    case 'R-202': return cell.robots[1]?.phase ?? '';
    case 'PR-301': return press(cell);
    case 'HPU-301': return !cell.controls.hydraulic_enabled ? 'off' : cell.pump_loaded ? 'charging' : 'idling';
    case 'CT-401': return cell.fan_speed > 0.01 ? 'running' : 'stopped';
    case 'T-401': return '';
    default: return view && view.speed > 1 ? 'running' : 'stopped';
  }
}
