import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { clock } from '../format';

export const SERIES_COLORS = ['#24a5c6', '#c9774a', '#9a7bea', '#6aa84f'];

export interface Line {
  label: string;
  color: string;
  values: (number | null)[];
  low?: (number | null)[];
  high?: (number | null)[];
  dashed?: boolean;
}

export interface Rule {
  value: number;
  level: 'warning' | 'alarm';
}

export interface Marker {
  x: number;
  text: string;
  level?: string;
}

interface ChartProps {
  x: number[];
  lines: Line[];
  unit: string;
  height: number;
  rules?: Rule[];
  markers?: Marker[];
  range?: [number, number] | null;
  sync?: string;
  onZoom?: (range: [number, number] | null) => void;
  onCursor?: (index: number | null) => void;
  xLabel?: 'time' | 'frequency';
  label: string;
}

const FONT = '11px "Instrument Sans Variable", sans-serif';
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Line chart on one axis. Drag to zoom, double-click to reset. */
export function Chart(props: ChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const latest = useRef(props);
  latest.current = props;

  const shape = props.lines.map((l) => `${l.label}${l.color}${l.low ? 'b' : ''}${l.dashed ? 'd' : ''}`).join('|');

  // Rebuilt when the set of lines changes, updated in place when only data does.
  useEffect(() => {
    const element = host.current!;
    const { lines, unit, sync, xLabel = 'time' } = latest.current;
    const axis = { stroke: css('--mute'), font: FONT, ticks: { stroke: css('--line-strong'), width: 1, size: 4 } };

    const series: uPlot.Series[] = [{}];
    const bands: uPlot.Band[] = [];
    for (const line of lines) {
      if (line.low) {
        const at = series.length;
        series.push({ width: 0, points: { show: false } }, { width: 0, points: { show: false } });
        bands.push({ series: [at + 1, at], fill: `${line.color}38` });
      }
      series.push({
        label: line.label, stroke: line.color, width: 1.75, points: { show: false },
        dash: line.dashed ? [5, 4] : undefined, spanGaps: false,
      });
    }

    const chart = new uPlot(
      {
        width: element.clientWidth || 400,
        height: latest.current.height,
        padding: [8, 12, 0, 0],
        legend: { show: false },
        cursor: {
          sync: sync ? { key: sync } : undefined,
          drag: { x: true, y: false, setScale: false },
          points: { size: 7 },
        },
        scales: {
          x: { time: false },
          y: {
            range: (_, low, high) => {
              if (low === null || high === null) return [0, 1];
              const pad = Math.max((high - low) * 0.12, Math.abs(high) * 0.01, 1e-3);
              return [low >= 0 && low - pad < 0 ? 0 : low - pad, high + pad];
            },
          },
        },
        series,
        bands,
        axes: [
          {
            ...axis, size: 26, grid: { show: false }, space: 70,
            incrs: xLabel === 'time'
              ? [1, 5, 10, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400]
              : [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000],
            values: (_, ticks) => ticks.map((t) => (xLabel === 'time' ? clock(t) : `${t} Hz`)),
          },
          {
            ...axis, size: 58, space: 34,
            grid: { stroke: css('--line'), width: 1 },
            values: (_, ticks) => ticks.map((t) => String(Number(t.toPrecision(6)))),
          },
        ],
        hooks: {
          drawClear: [(u) => drawRules(u, latest.current)],
          draw: [(u) => drawMarkers(u, latest.current)],
          setSelect: [(u) => {
            if (u.select.width < 6) return;
            const from = u.posToVal(u.select.left, 'x');
            const to = u.posToVal(u.select.left + u.select.width, 'x');
            u.setSelect({ left: 0, top: 0, width: 0, height: 0 }, false);
            latest.current.onZoom?.([from, to]);
          }],
          setCursor: [(u) => latest.current.onCursor?.(u.cursor.idx ?? null)],
        },
      },
      dataOf(latest.current),
      element,
    );
    void unit;
    const reset = () => latest.current.onZoom?.(null);
    chart.over.addEventListener('dblclick', reset);
    plot.current = chart;
    applyRange(chart, latest.current);

    const observer = new ResizeObserver(() => {
      if (element.clientWidth) chart.setSize({ width: element.clientWidth, height: latest.current.height });
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      chart.destroy();
      plot.current = null;
    };
  }, [shape, props.sync, props.height]);

  useEffect(() => {
    const chart = plot.current;
    if (!chart) return;
    chart.batch(() => {
      chart.setData(dataOf(props), false);
      applyRange(chart, props);
    });
  }, [props.x, props.lines, props.range, props.rules, props.markers]);

  return <div className="chart" ref={host} role="img" aria-label={props.label} />;
}

function dataOf({ x, lines }: ChartProps): uPlot.AlignedData {
  return [x, ...lines.flatMap((line) => (line.low ? [line.low, line.high!, line.values] : [line.values]))] as uPlot.AlignedData;
}

function applyRange(chart: uPlot, { x, range }: ChartProps): void {
  const min = range ? range[0] : (x[0] ?? 0);
  const max = range ? range[1] : (x.at(-1) ?? 1);
  chart.setScale('x', { min, max: max > min ? max : min + 1 });
}

// Limits sit behind the data. Only those inside the visible range are drawn, so a
// distant limit does not flatten the signal.
function drawRules(u: uPlot, { rules = [] }: ChartProps): void {
  const { ctx, bbox } = u;
  ctx.save();
  for (const { value, level } of rules) {
    const y = Math.round(u.valToPos(value, 'y', true));
    if (y < bbox.top || y > bbox.top + bbox.height) continue;
    ctx.strokeStyle = css(level === 'alarm' ? '--red' : '--amber');
    ctx.lineWidth = devicePixelRatio;
    ctx.setLineDash(level === 'alarm' ? [] : [6 * devicePixelRatio, 4 * devicePixelRatio]);
    ctx.beginPath();
    ctx.moveTo(bbox.left, y);
    ctx.lineTo(bbox.left + bbox.width, y);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMarkers(u: uPlot, { markers = [] }: ChartProps): void {
  const { ctx, bbox } = u;
  const k = devicePixelRatio;
  ctx.save();
  ctx.font = `${11 * k}px "Instrument Sans Variable", sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let clear = -Infinity;
  for (const marker of markers) {
    const x = Math.round(u.valToPos(marker.x, 'x', true));
    if (x < bbox.left || x > bbox.left + bbox.width) continue;
    ctx.strokeStyle = marker.level === 'alarm' ? css('--red') : marker.level === 'warning' ? css('--amber') : css('--mute');
    ctx.lineWidth = k;
    ctx.setLineDash([2 * k, 3 * k]);
    ctx.beginPath();
    ctx.moveTo(x, bbox.top);
    ctx.lineTo(x, bbox.top + bbox.height);
    ctx.stroke();
    // Labels that would overlap the previous one are left out.
    const width = ctx.measureText(marker.text).width;
    if (marker.text && x > clear) {
      const left = Math.min(x + 5 * k, bbox.left + bbox.width - width - 2 * k);
      ctx.fillStyle = css('--ink-2');
      ctx.fillText(marker.text, left, bbox.top + 11 * k);
      clear = left + width + 8 * k;
    }
  }
  ctx.restore();
}
