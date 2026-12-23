import { useMemo } from 'react';
import { useLive } from '../live';

const POINTS = 180;

/** Small line of the latest readings, with the warning limit if it is near. */
export function Trend({ signal, width = 120, height = 28 }: { signal: string; width?: number; height?: number }) {
  const entry = useLive((state) => state.signals.get(signal));
  const seq = useLive((state) => state.readings?.seq);

  const drawing = useMemo(() => {
    if (!entry) return null;
    const { history } = useLive.getState();
    const values = history.values.slice(-POINTS);
    const points = history.t.slice(-POINTS).map((time, i) => [time, values[i]?.[entry.index] ?? null] as const);
    const known = points.flatMap(([, value]) => (value === null ? [] : [value]));
    if (known.length < 2) return null;

    // At least forty sensor steps tall, so noise does not look like an event.
    const least = 40 * Math.max(entry.info.noise, entry.info.resolution / 4);
    const mid = (Math.max(...known) + Math.min(...known)) / 2;
    const half = Math.max(Math.max(...known) - mid, least / 2) * 1.1;
    const [from, to] = [points[0]![0], points.at(-1)![0]];
    const x = (time: number) => ((time - from) / Math.max(to - from, 1)) * (width - 4) + 1;
    const y = (value: number) => height / 2 - ((value - mid) / half) * (height / 2 - 2);

    let path = '';
    let pen = false;
    for (const [time, value] of points) {
      if (value === null) { pen = false; continue; }
      path += `${pen ? 'L' : 'M'}${x(time).toFixed(1)} ${y(value).toFixed(1)}`;
      pen = true;
    }
    const last = points.at(-1)!;
    const limit = [entry.info.high_warning, entry.info.low_warning].find(
      (one) => one !== null && Math.abs(one - mid) < half,
    );
    return {
      path,
      dot: last[1] === null ? null : [x(last[0]), y(last[1])],
      limit: limit === undefined || limit === null ? null : y(limit),
    };
    // Redrawn when the numbers next to it change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry, seq, width, height]);

  return (
    <svg className="trend" width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMid meet" aria-hidden="true">
      {drawing?.limit != null && <line className="trend-limit" x1="0" x2={width} y1={drawing.limit} y2={drawing.limit} />}
      {drawing && <path d={drawing.path} />}
      {drawing?.dot && <circle cx={drawing.dot[0]} cy={drawing.dot[1]} r="2" />}
    </svg>
  );
}
