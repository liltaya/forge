import { api } from '@backend';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chart, SERIES_COLORS } from '../components/Chart';
import type { Line, Marker, Rule } from '../components/Chart';
import { StatusMark } from '../components/Tag';
import { clock, describe, duration, reading } from '../format';
import { useLive } from '../live';
import type { Series, SessionInfo, Signal } from '../types';

const MAX_SIGNALS = 4;
const RANGES: [string, number | null][] = [['10 min', 600], ['1 hour', 3600], ['Whole session', null]];
const START = ['PR-301.die_temp', 'HPU-301.oil_temp', 'P-401.flow'];

/** Signals on synchronised charts, one chart per unit. */
export function Telemetry() {
  const registry = useLive((state) => state.registry);
  const session = useLive((state) => state.readings?.session);
  const now = useLive((state) => state.readings?.t ?? 0);
  const alarms = useLive((state) => state.readings?.alarms);
  const events = useLive((state) => state.events);

  const [chosen, setChosen] = useState<string[]>(START);
  const [span, setSpan] = useState<number | null>(600);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [other, setOther] = useState<SessionInfo | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [data, setData] = useState<{ main: Series[]; other: Series[] }>({ main: [], other: [] });
  const [cursor, setCursor] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => { api.sessions().then(setSessions, () => undefined); }, [session]);

  // Follows the run until the person zooms in. One request at a time: the next one
  // starts after the last answer, so a slow answer is late and never thrown away.
  useEffect(() => {
    if (!session || !chosen.length) return;
    let live = true;
    let timer = 0;
    const load = async () => {
      const end = zoom ? zoom[1] : (useLive.getState().frame?.t ?? 0);
      const start = zoom ? zoom[0] : span === null ? 0 : Math.max(0, end - span);
      try {
        const [main, second] = await Promise.all([
          api.series(session, chosen, start, end, 1200),
          other ? api.series(other.id, chosen, start, end, 1200) : [],
        ]);
        if (live) { setData({ main, other: second }); setError(''); }
      } catch (reason) {
        if (live) setError((reason as Error).message);
      }
      if (live && !zoom) timer = window.setTimeout(load, 500);
    };
    void load();
    return () => { live = false; window.clearTimeout(timer); };
  }, [session, chosen, span, zoom, other]);

  const toggle = (id: string) =>
    setChosen((list) => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]));

  const infos = useMemo(
    () => new Map(registry?.signals.map((signal) => [signal.id, signal])), [registry],
  );

  const markers = useMemo<Marker[]>(
    () => (registry ? events
      .map((event) => ({ event, text: describe(event, registry) }))
      .filter(({ event, text }) => event.kind === 'action' || (text.level !== 'normal' && chosen.includes(String(event.data.signal))))
      .map(({ event, text }) => ({ x: event.t, text: event.kind === 'action' ? text.text : '', level: text.level })) : []),
    [events, registry, chosen],
  );

  const range = useMemo<[number, number]>(() => {
    if (zoom) return zoom;
    const end = Math.max(now, 1);
    return [span === null ? 0 : Math.max(0, end - span), end];
  }, [zoom, span, now]);

  if (!registry || !session) return <main className="loading">Waiting for the simulation</main>;

  const earlier = sessions.filter((one) => one.id !== session && one.duration > 10);
  const units = [...new Set(chosen.map((id) => infos.get(id)!.unit))];
  const width = data.main[0]?.width ?? 1;

  return (
    <main className="telemetry">
      <aside className="picker" aria-label="Signals">
        <h2>Signals</h2>
        <p className="hint">{chosen.length} of {MAX_SIGNALS} chosen. Signals with the same unit share a chart.</p>
        {registry.equipment.map((equipment) => (
          <fieldset key={equipment.id}>
            <legend>{equipment.id} {equipment.name}</legend>
            {registry.signals.filter((signal) => signal.equipment === equipment.id).map((signal) => {
              const at = chosen.indexOf(signal.id);
              return (
                <label key={signal.id} data-off={at < 0 && chosen.length >= MAX_SIGNALS || undefined}>
                  <input
                    type="checkbox" checked={at >= 0} disabled={at < 0 && chosen.length >= MAX_SIGNALS}
                    onChange={() => toggle(signal.id)}
                  />
                  <span>{signal.name}</span>
                  <StatusMark level={alarms?.[signal.id] ?? 'normal'} />
                  <i>{signal.unit}</i>
                </label>
              );
            })}
          </fieldset>
        ))}
      </aside>

      <section className="plots">
        <div className="plot-tools">
          <div role="group" aria-label="Time range" className="segmented">
            {RANGES.map(([label, seconds]) => (
              <button key={label} type="button" aria-pressed={!zoom && span === seconds} onClick={() => { setSpan(seconds); setZoom(null); }}>
                {label}
              </button>
            ))}
          </div>
          {zoom && (
            <button type="button" onClick={() => setZoom(null)}>
              Leave zoom, {clock(zoom[0])} to {clock(zoom[1])}
            </button>
          )}
          {earlier.length > 0 && (
            <label>
              Compare with
              <select value={other?.id ?? ''} onChange={(event) => setOther(sessions.find((one) => one.id === Number(event.target.value)) ?? null)}>
                <option value="">nothing</option>
                {earlier.map((one) => (
                  <option key={one.id} value={one.id}>Session {one.id}, {one.name}, {duration(one.duration)}</option>
                ))}
              </select>
            </label>
          )}
          {api.exportUrl && (
            <span className="plot-export">
              Export this session
              <a href={api.exportUrl(session, 'csv', chosen)} download>CSV</a>
              <a href={api.exportUrl(session, 'json', chosen)} download>JSON</a>
            </span>
          )}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {!chosen.length && <p className="empty">Choose a signal on the left to plot it.</p>}
        {units.map((unit) => (
          <Plot
            key={unit} unit={unit} chosen={chosen} infos={infos} data={data} other={other} width={width}
            range={range} markers={markers} cursor={cursor} onCursor={setCursor} onZoom={setZoom}
            height={units.length === 1 ? 420 : units.length === 2 ? 270 : 190}
          />
        ))}
        {chosen.length > 0 && (
          <p className="hint">
            Drag across a chart to zoom, double-click to go back.
            {width > 1 ? ` Lines are ${width} s means, bands are the smallest and largest reading.` : ' Every reading is shown, one per second.'}
          </p>
        )}
      </section>
    </main>
  );
}

interface PlotProps {
  unit: string;
  chosen: string[];
  infos: Map<string, Signal>;
  data: { main: Series[]; other: Series[] };
  other: SessionInfo | null;
  width: number;
  range: [number, number];
  markers: Marker[];
  cursor: number | null;
  height: number;
  onCursor: (index: number | null) => void;
  onZoom: (range: [number, number] | null) => void;
}

function Plot({ unit, chosen, infos, data, other, width, range, markers, cursor, height, onCursor, onZoom }: PlotProps) {
  const mine = data.main.filter((series) => infos.get(series.signal)?.unit === unit && chosen.includes(series.signal));
  const x = useMemo(() => mine[0]?.t ?? [], [data, unit]);

  const lines = useMemo<Line[]>(() => mine.flatMap((series) => {
    // Colour follows the signal's place in the selection, in every chart.
    const color = SERIES_COLORS[chosen.indexOf(series.signal)]!;
    const main: Line = { label: series.signal, color, values: series.mean };
    if (width > 1) Object.assign(main, { low: series.minimum, high: series.maximum });
    const twin = data.other.find((one) => one.signal === series.signal);
    if (!twin?.t.length) return [main];
    // An older session may only have coarser averages left.
    const at = new Map(twin.t.map((t, i) => [t, twin.mean[i] ?? null]));
    const values = series.t.map((t) => at.get(t - (t % twin.width)) ?? null);
    return [main, { label: `${series.signal} before`, color, dashed: true, values }];
  }), [data, chosen, unit, width]);

  // Limits are drawn when the chart holds one signal; with more it would be unclear
  // whose limit it is.
  const rules = useMemo<Rule[]>(() => {
    const info = mine.length === 1 ? infos.get(mine[0]!.signal) : undefined;
    if (!info) return [];
    return ([['warning', info.low_warning], ['warning', info.high_warning], ['alarm', info.low_alarm], ['alarm', info.high_alarm]] as const)
      .flatMap(([level, value]) => (value === null ? [] : [{ level, value }]));
  }, [data, unit]);

  const index = cursor !== null && cursor < x.length ? cursor : x.length - 1;
  return (
    <div className="plot">
      <div className="plot-legend">
        {mine.map((series) => {
          const info = infos.get(series.signal)!;
          return (
            <span key={series.signal}>
              <i style={{ background: SERIES_COLORS[chosen.indexOf(series.signal)] }} />
              {info.equipment} {info.name.toLowerCase()}
              <b>{reading(series.mean[index], info)}</b> {unit}
            </span>
          );
        })}
        {other && (
          <span className="hint">
            {lines.some((line) => line.dashed) ? `Dashed: session ${other.id}` : `Session ${other.id} has no data here`}
          </span>
        )}
        <span className="plot-time">{x[index] !== undefined && clock(x[index]!)}</span>
      </div>
      <Chart
        x={x} lines={lines} height={height} rules={rules} markers={markers} range={range}
        sync="telemetry" onCursor={onCursor} onZoom={useCallback((next: [number, number] | null) => onZoom(next), [onZoom])}
        label={`${mine.map((series) => series.signal).join(', ')} in ${unit}`}
      />
    </div>
  );
}
