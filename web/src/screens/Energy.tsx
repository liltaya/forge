import { api } from '@backend';
import { useEffect, useMemo, useState } from 'react';
import { cost, loadTariff, money, saveTariff, ticks, timeTicks } from '../energy';
import type { Tariff } from '../energy';
import { clock, duration } from '../format';
import { useLive } from '../live';
import type { EnergyInterval, EnergyReport, Registry, SessionInfo } from '../types';

const INTERVALS: [string, number][] = [['1 min', 60], ['5 min', 300], ['15 min', 900]];
const BALANCE: [string, string, string][] = [
  ['electrical', 'in', 'Electrical energy'],
  ['billet_heat', 'in', 'Heat taken from the hot billets'],
  ['forming_work', 'out', 'Work left in the forged parts'],
  ['to_air', 'out', 'Heat given to the hall air'],
  ['stored', 'kept', 'Stored in metal, oil and water'],
  ['unaccounted', '', 'Not accounted for'],
];

/** Totals, demand and cost of one session, read from the engine's energy counters. */
export function Energy() {
  const registry = useLive((state) => state.registry);
  const live = useLive((state) => state.readings?.session);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [interval, setEvery] = useState(900);
  const [tariff, setTariff] = useState<Tariff>(loadTariff);
  const [report, setReport] = useState<EnergyReport | null>(null);
  const [error, setError] = useState('');

  const session = chosen ?? live;
  useEffect(() => { api.sessions().then(setSessions, () => undefined); }, [live]);

  // The live session keeps counting. One request at a time, like the telemetry screen.
  useEffect(() => {
    if (!session) return;
    let wanted = true;
    let timer = 0;
    const load = async () => {
      try {
        const next = await api.energy(session, interval);
        if (wanted) { setReport(next); setError(''); }
      } catch (reason) {
        // Numbers of another session, or of a moment ago, must not stay on screen.
        if (wanted) { setReport(null); setError((reason as Error).message); }
      }
      if (wanted && session === live) timer = window.setTimeout(load, 2000);
    };
    void load();
    return () => { wanted = false; window.clearTimeout(timer); };
  }, [session, interval, live]);
  useEffect(() => setReport(null), [session]);

  const price = (key: keyof Tariff, label: string, unit: string, step: number) => (
    <label>
      {label}
      <span className="with-unit energy-unit">
        <input
          type="number" min={0} max={1000} step={step} value={tariff[key]}
          onChange={(event) => {
            const value = event.target.valueAsNumber;
            if (!Number.isFinite(value) || value < 0) return;
            const next = { ...tariff, [key]: value };
            setTariff(next);
            saveTariff(next);
          }}
        />
        {unit}
      </span>
    </label>
  );

  if (!registry || !session) return <main className="loading">Waiting for the simulation</main>;
  const shown = report && report.intervals.length > 0 ? report : null;

  return (
    <main className="energy">
      <aside className="energy-form" aria-label="Energy settings">
        <h2>Energy</h2>
        <p className="hint">
          The engine counts the energy of every machine while it simulates. This screen reads those
          counters once per simulated minute, so the numbers are sums, not estimates from samples.
        </p>
        <label>
          Session
          <select
            value={chosen ?? ''}
            onChange={(event) => setChosen(event.target.value ? Number(event.target.value) : null)}
          >
            <option value="">Session {live}, live</option>
            {sessions.filter((one) => one.id !== live).map((one) => (
              <option key={one.id} value={one.id}>
                Session {one.id}, {one.name}, {duration(one.duration)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span id="demand-interval">Demand averaged over</span>
          <div role="group" aria-labelledby="demand-interval" className="segmented">
            {INTERVALS.map(([label, seconds]) => (
              <button key={seconds} type="button" aria-pressed={interval === seconds} onClick={() => setEvery(seconds)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <h3>Tariff</h3>
        <p className="hint">Example prices. Enter the ones on your own bill.</p>
        {price('energyPrice', 'Energy', '$ per kWh', 0.01)}
        {price('demandPrice', 'Peak demand, per month', '$ per kW', 0.5)}
        {error && <p className="error" role="alert">{error}</p>}
      </aside>

      {shown ? <Report report={shown} tariff={tariff} registry={registry} /> : (
        <section className="lab-empty">
          <h2>{report ? 'No energy readings' : error ? 'No report' : 'Reading the meter'}</h2>
          {!report && error && <p>{error}</p>}
          {report && (
            <p>
              This session has no meter readings. Sessions recorded before the energy screen existed
              have none, and a new session gets its first after a moment.
            </p>
          )}
        </section>
      )}
    </main>
  );
}

function Report({ report, tariff, registry }: { report: EnergyReport; tariff: Tariff; registry: Registry }) {
  const price = cost(report, tariff);
  const span = `${report.interval / 60} min`;
  const peakNote = report.peak_start === null
    ? `needs one full ${span}`
    : `${span} from ${clock(report.peak_start)}`;

  const figures: [string, string, string, string][] = [
    ['Electrical energy', report.energy_kwh.toFixed(2), 'kWh', `in ${duration(report.end - report.start)}`],
    ['Average power', report.average_kw === null ? 'n/a' : report.average_kw.toFixed(2), 'kW', ''],
    ['Peak demand', report.peak_kw === null ? 'n/a' : report.peak_kw.toFixed(2), 'kW', peakNote],
    ['Load factor', report.load_factor === null ? 'n/a' : (100 * report.load_factor).toFixed(0), '%', `mean of the full ${span} intervals over the peak`],
    ['Energy per part', report.energy_per_part_wh === null ? 'n/a' : report.energy_per_part_wh.toFixed(1), 'Wh', `${report.parts} parts`],
    ['Energy cost', money(price.energy), '$', 'this session'],
    ['Cost per part', price.perPart === null ? 'n/a' : (100 * price.perPart).toFixed(2), 'cents', 'energy only'],
    ['Demand charge', money(price.demandPerMonth), '$', `per month, if this ${span} peak stands`],
  ];

  return (
    <section className="energy-report">
      <dl className="figures">
        {figures.map(([label, value, unit, note]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><b>{value}</b> {unit}</dd>
            <dd className="hint">{note}</dd>
          </div>
        ))}
      </dl>
      <Demand report={report} />
      <div className="energy-split">
        <Machines report={report} registry={registry} />
        <Balance report={report} />
      </div>
    </section>
  );
}

const describe = (one: EnergyInterval) =>
  `${clock(one.start)} to ${clock(one.end)}: ${one.demand_kw.toFixed(2)} kW, `
  + `${one.energy_kwh.toFixed(3)} kWh, ${one.parts} parts${one.complete ? '' : ', not a full interval'}`;

/** One bar per interval. Its height is the mean power, its width the time it covers. */
function Demand({ report }: { report: EnergyReport }) {
  const [hover, setHover] = useState<EnergyInterval | null>(null);
  const { intervals, peak_start: peakStart } = report;
  const marks = useMemo(() => ticks(Math.max(...intervals.map((one) => one.demand_kw))), [intervals]);
  const top = marks[marks.length - 1]!;
  const peak = intervals.find((one) => one.complete && one.start === peakStart);
  const told = hover ?? peak ?? intervals[intervals.length - 1]!;
  const length = report.end - report.start;
  const times = timeTicks(report.start, report.end);

  return (
    <figure className="demand">
      <figcaption>
        <h3>Demand: mean power per {report.interval / 60} min, in kW</h3>
        <p className="demand-told">{hover ? '' : peak ? 'Peak, ' : 'Latest, '}{describe(told)}</p>
      </figcaption>
      <div className="demand-plot" aria-hidden="true" onMouseLeave={() => setHover(null)}>
        {marks.map((mark) => (
          <span key={mark} className="demand-line" style={{ bottom: `${(100 * mark) / top}%` }}><i>{mark}</i></span>
        ))}
        <div className="demand-bars" data-dense={intervals.length > 90 || undefined}>
          {intervals.map((one) => (
            <div
              key={one.start} style={{ flexGrow: one.end - one.start }}
              onMouseEnter={() => setHover(one)}
            >
              <i
                style={{ height: `${(100 * one.demand_kw) / top}%` }}
                data-peak={one === peak || undefined} data-open={!one.complete || undefined}
                data-on={one === hover || undefined}
              />
            </div>
          ))}
        </div>
      </div>
      <div className="demand-times" aria-hidden="true">
        {times.map((time) => (
          <span key={time} style={{ left: `${(100 * (time - report.start)) / length}%` }}>{clock(time)}</span>
        ))}
      </div>
      <p className="hint demand-key">
        <i className="demand-swatch" data-peak="true" /> highest full interval
        {intervals.some((one) => !one.complete) && (
          <><i className="demand-swatch" data-open="true" /> interval not finished, left out of the peak</>
        )}
      </p>
      <details className="order">
        <summary>All {intervals.length} intervals as a table</summary>
        <table>
          <thead><tr><th>Interval</th><th>Mean power, kW</th><th>Energy, kWh</th><th>Parts</th></tr></thead>
          <tbody>
            {intervals.map((one) => (
              <tr key={one.start}>
                <th>{clock(one.start)} to {clock(one.end)}{one.complete ? '' : ', not full'}</th>
                <td>{one.demand_kw.toFixed(2)}</td>
                <td>{one.energy_kwh.toFixed(3)}</td>
                <td>{one.parts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function Machines({ report, registry }: { report: EnergyReport; registry: Registry }) {
  const rows = Object.entries(report.consumers).sort((a, b) => b[1] - a[1]);
  const largest = Math.max(...rows.map(([, value]) => value), 1e-12);
  const name = (id: string) =>
    id === 'robots' ? 'Robots R-201 and R-202' : `${id} ${registry.equipment.find((one) => one.id === id)?.name ?? ''}`;
  const hours = (report.end - report.start) / 3600;

  return (
    <table className="machines">
      <caption>By machine</caption>
      <thead><tr><th>Machine</th><th><span className="sr">Share as a bar</span></th><th>kWh</th><th>Share</th><th>Mean kW</th></tr></thead>
      <tbody>
        {rows.map(([id, value]) => (
          <tr key={id}>
            <th>{name(id)}</th>
            <td className="machines-bar" aria-hidden="true"><i style={{ width: `${(100 * value) / largest}%` }} /></td>
            <td>{value.toFixed(2)}</td>
            <td>{report.energy_kwh > 0 ? `${((100 * value) / report.energy_kwh).toFixed(0)} %` : 'n/a'}</td>
            <td>{(value / hours).toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Rounded to 0.00 a small error would look like a perfect balance.
const amount = (kwh: number) => (kwh !== 0 && Math.abs(kwh) < 0.005 ? kwh.toExponential(0) : kwh.toFixed(2));

function Balance({ report }: { report: EnergyReport }) {
  return (
    <table className="balance">
      <caption>Energy balance of the cell</caption>
      <thead><tr><th>Flow</th><th></th><th>kWh</th></tr></thead>
      <tbody>
        {BALANCE.map(([key, side, label]) => (
          <tr key={key} data-side={side}>
            <th>{label}</th>
            <td>{side}</td>
            <td>{amount(report.balance[key] ?? 0)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><td colSpan={3} className="hint">
          Stored energy is calculated from temperatures, speeds and pressures, not from the flows.
          The last row is therefore the error of the simulation.
        </td></tr>
      </tfoot>
    </table>
  );
}
