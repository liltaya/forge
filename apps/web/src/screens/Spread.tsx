import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { clock, duration } from '../format';
import type { Experiment, Registry } from '../types';

// Plan of the cell, as in the 3D view seen from above.
const NODES: Record<string, [number, number]> = {
  'CT-401': [70, 60], 'T-401': [200, 60], 'P-401': [330, 60], 'HPU-301': [610, 60],
  'PR-301': [470, 140], 'R-201': [340, 205], 'R-202': [600, 205], 'CV-101': [470, 270],
};
const W = 118;
const H = 46;

/** Where the fault has reached after a given time. Measured, not scripted. */
export function Spread({ data, registry, until, onUntil, longest }: {
  data: Experiment; registry: Registry; until: number; longest: number; onUntil: (t: number) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const latest = useRef(until);
  latest.current = until;

  const reached = useMemo(() => {
    const first = new Map<string, number>();
    for (const { equipment, time } of data.propagation) {
      if (!first.has(equipment)) first.set(equipment, time);
    }
    return first;
  }, [data]);

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function advance(now) {
      const next = latest.current + ((now - last) / 8000) * longest;
      last = now;
      onUntil(Math.min(next, longest));
      if (next >= longest) setPlaying(false);
      else frame = requestAnimationFrame(advance);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, longest, onUntil]);

  const changed = (id: string) => (reached.get(id) ?? Infinity) <= until;
  const count = [...reached].filter(([id, t]) => id in NODES && t <= until).length;

  return (
    <div className="spread">
      <svg viewBox="0 0 700 310" role="img" aria-label={`${count} machines affected ${duration(until)} after the fault`}>
        {registry.couplings.map(({ source, target, medium }) => {
          const [a, b] = [NODES[source]!, NODES[target]!];
          const active = changed(source) && changed(target);
          return <path key={source + target} className="spread-edge" data-medium={medium} data-active={active} d={edge(a, b)} />;
        })}
        {Object.entries(NODES).map(([id, [x, y]]) => {
          const at = reached.get(id);
          const on = changed(id);
          return (
            <g key={id} className="spread-node" data-on={on} transform={`translate(${x - W / 2} ${y - H / 2})`}>
              <rect width={W} height={H} rx="2" />
              <text x="10" y="19" className="spread-id">{id}</text>
              <text x="10" y="36" className="spread-time">
                {on ? `after ${duration(at!)}` : at === undefined ? 'unchanged' : 'not yet'}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="spread-scrub">
        <button
          type="button" aria-label={playing ? 'Pause' : 'Play the spread'}
          onClick={() => { if (!playing && until >= longest) onUntil(0); setPlaying(!playing); }}
        >
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <input
          type="range" min={0} max={longest} step={10} value={until} aria-label="Time after the fault"
          onChange={(event) => { setPlaying(false); onUntil(Number(event.target.value)); }}
        />
        <output>{clock(until)} after the fault</output>
      </div>
    </div>
  );
}

function edge([x1, y1]: [number, number], [x2, y2]: [number, number]): string {
  // Long runs along the back row pass above the machines between them.
  if (y1 === y2 && Math.abs(x1 - x2) > 200) return `M${x1} ${y1 - H / 2}V14H${x2}V${y2 - H / 2}`;
  if (y1 === y2) return `M${x1} ${y1}H${x2}`;
  const mid = (y1 + y2) / 2;
  if (Math.abs(x1 - x2) > 300) return `M${x1} ${y1}V26H${x2}V${y2}`;
  return `M${x1} ${y1}V${mid}H${x2}V${y2}`;
}
