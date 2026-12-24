import { Suspense, lazy, useRef, useState } from 'react';
import { Boundary } from '../components/Boundary';
import { EquipmentList } from '../components/EquipmentList';
import { Faults } from '../components/Faults';
import { Icon } from '../components/Icon';
import { Readings } from '../components/Readings';
import { StatusMark } from '../components/Tag';
import { Timeline } from '../components/Timeline';
import { Trend } from '../components/Trend';
import { ViewTools } from '../components/ViewTools';
import { faultLabel, reading } from '../format';
import { useLive, useReading, useSignal } from '../live';
import { useView, view } from '../view';

const Cell = lazy(() => import('../scene/Cell'));

const KEY_SIGNALS = ['CELL.throughput', 'CELL.power', 'PR-301.die_temp', 'HPU-301.oil_temp', 'P-401.flow'];

function KeyReading({ id }: { id: string }) {
  const signal = useSignal(id);
  const value = useReading(id);
  const level = useLive((state) => state.readings?.alarms[id] ?? 'normal');
  if (!signal) return null;
  return (
    <div className="key" data-level={level}>
      <dt>{signal.name}<StatusMark level={level} /></dt>
      <dd><b>{reading(value, signal)}</b> {value === null ? '' : signal.unit}</dd>
      <Trend signal={id} width={150} height={26} />
    </div>
  );
}

export function Overview() {
  const viewport = useRef<HTMLDivElement>(null);
  const [listOpen, setListOpen] = useState(() => window.innerWidth > 760);
  const selected = useView((state) => state.selected);
  const ready = useLive((state) => state.frame !== null);

  return (
    <main className="overview" data-list={listOpen ? 'open' : 'closed'}>
      <EquipmentList open={listOpen} onToggle={() => setListOpen(!listOpen)} />
      <div className="viewport" ref={viewport}>
        {ready && (
          <Boundary>
            <Suspense fallback={<p className="loading">Building the cell</p>}><Cell /></Suspense>
          </Boundary>
        )}
        <ViewTools frame={viewport} />
      </div>
      <dl className="keys">{KEY_SIGNALS.map((id) => <KeyReading key={id} id={id} />)}</dl>
      <aside className="detail" aria-label="Selected machine">
        {selected ? <MachinePanel id={selected} /> : <CellPanel />}
      </aside>
      <Timeline />
    </main>
  );
}

function MachinePanel({ id }: { id: string }) {
  const registry = useLive((state) => state.registry);
  if (!registry) return null;
  return (
    <>
      <div className="panel-head">
        <h2><span>{id}</span> {registry.equipment.find((one) => one.id === id)?.name}</h2>
        <button type="button" className="button-bare" aria-label="Clear the selection" onClick={() => view.select(null)}>
          <Icon name="close" />
        </button>
      </div>
      <Readings equipment={id} />
      <p className="detail-link"><a href={`#/inspect/${id}`}>Open {id} in the inspector</a></p>
      <Faults equipment={id} key={id} />
    </>
  );
}

function CellPanel() {
  const registry = useLive((state) => state.registry);
  const frame = useLive((state) => state.readings);
  if (!registry || !frame) return null;
  const { cell } = frame;
  const kilowatt = (watt: number) => `${(watt / 1000).toFixed(1)} kW`;
  return (
    <>
      <div className="panel-head"><h2>Forging cell</h2></div>
      <Readings equipment="CELL" />
      <section>
        <h3>Heat into the coolant</h3>
        <dl className="facts">
          <div><dt>Die</dt><dd>{kilowatt(cell.heat.die)}</dd></div>
          <div><dt>Hydraulic oil</dt><dd>{kilowatt(cell.heat.oil_cooler)}</dd></div>
          <div><dt>Motor M-301 jacket</dt><dd>{kilowatt(cell.heat.jacket)}</dd></div>
          <div><dt>Pump losses</dt><dd>{kilowatt(cell.heat.pump)}</dd></div>
          <div className="facts-total"><dt>Rejected by the cooler</dt><dd>{kilowatt(cell.heat.cooler)}</dd></div>
        </dl>
      </section>
      <section>
        <h3>Production</h3>
        <dl className="facts">
          <div><dt>Parts forged since the warm-up began</dt><dd>{cell.parts_done}</dd></div>
          <div><dt>Billets refused, no room on the belt</dt><dd>{cell.feeds_blocked}</dd></div>
          <div>
            <dt title="Energy in, minus energy out, minus energy stored, over energy in">Energy balance error</dt>
            <dd>{Math.abs(cell.energy_residual).toExponential(0)}</dd>
          </div>
        </dl>
      </section>
      <section>
        <h3>Active faults</h3>
        {cell.faults.length === 0
          ? <p className="hint">None. Select a machine to inject one.</p>
          : <ul className="plain">{cell.faults.map((f) => (
              <li key={f.kind + f.target}>{faultLabel(f, registry)}, {Math.round(f.level * 100)} %</li>
            ))}</ul>}
      </section>
    </>
  );
}
