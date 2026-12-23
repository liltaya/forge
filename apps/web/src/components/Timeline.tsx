import { useMemo } from 'react';
import { clock, describe } from '../format';
import { useLive } from '../live';
import { StatusMark } from './Tag';

const SPAN = 1800; // s of simulated time shown

/** Events of the last half hour on a time axis, and the newest ones as text. */
export function Timeline() {
  const registry = useLive((state) => state.registry);
  const events = useLive((state) => state.events);
  const now = useLive((state) => state.readings?.t ?? 0);

  const described = useMemo(
    () => (registry ? events.map((event) => ({ ...event, ...describe(event, registry) })) : []),
    [events, registry],
  );
  const start = Math.max(0, now - SPAN);
  const at = (t: number) => `${((t - start) / SPAN) * 100}%`;
  const ticks = Array.from({ length: 7 }, (_, i) => Math.ceil(start / 300) * 300 + i * 300)
    .filter((t) => t < start + 0.97 * SPAN);

  return (
    <section className="timeline" aria-label="Events">
      <div className="timeline-axis" aria-hidden="true">
        {ticks.map((t) => <span key={t} className="timeline-tick" style={{ left: at(t) }}>{clock(t)}</span>)}
        {described.filter((event) => event.t >= start).map((event, i) => (
          <span
            key={`${event.t}-${i}`} className={`timeline-event timeline-${event.kind}`}
            style={{ left: at(event.t) }} title={`${clock(event.t)} ${event.text}`}
          >
            {event.kind === 'alarm' && event.level !== 'normal' ? <StatusMark level={event.level} /> : <i />}
          </span>
        ))}
        <span className="timeline-now" style={{ left: at(now) }} />
      </div>
      <ol className="timeline-list" aria-live="polite">
        {described.length === 0 && <li className="quiet">No events yet. Inject a fault to see how the cell reacts.</li>}
        {described.slice(-4).reverse().map((event, i) => (
          <li key={`${event.t}-${described.length - i}`}>
            <time>{clock(event.t)}</time>
            {event.kind === 'alarm' && <StatusMark level={event.level} />}
            <span>{event.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
