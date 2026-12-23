import { reading } from '../format';
import { useLive, useReading, useSignal } from '../live';
import { StatusMark } from './Tag';
import { Trend } from './Trend';

/** One line per signal of a machine: name, trend, value, unit. */
export function Readings({ equipment }: { equipment: string }) {
  const registry = useLive((state) => state.registry);
  const own = registry?.signals.filter((signal) => signal.equipment === equipment) ?? [];
  return (
    <ul className="readings">
      {own.map((signal) => <ReadingRow key={signal.id} id={signal.id} />)}
    </ul>
  );
}

function ReadingRow({ id }: { id: string }) {
  const signal = useSignal(id)!;
  const value = useReading(id);
  const level = useLive((state) => state.readings?.alarms[id] ?? 'normal');
  return (
    <li data-level={level}>
      <span className="readings-name">{signal.name}<StatusMark level={level} /></span>
      <Trend signal={id} width={60} height={22} />
      <span className="readings-value">{reading(value, signal)}</span>
      <span className="readings-unit">{value === null ? '' : signal.unit}</span>
    </li>
  );
}
