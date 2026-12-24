import { api } from '@backend';
import { useState } from 'react';
import { duration, faultLabel } from '../format';
import { useLive } from '../live';
import type { FaultType, Registry } from '../types';
import { useAction } from './useAction';

// Which faults make sense from a machine's panel.
const OFFERED: Record<string, string[]> = {
  'CV-101': ['conveyor_obstruction', 'motor_cooling_blocked', 'bearing_wear', 'rotor_unbalance', 'communication_loss'],
  'R-201': ['communication_loss'],
  'R-202': ['communication_loss'],
  'PR-301': ['sensor_drift', 'communication_loss'],
  'HPU-301': ['hydraulic_leak', 'motor_cooling_blocked', 'bearing_wear', 'rotor_unbalance', 'communication_loss'],
  'P-401': ['suction_blockage', 'motor_cooling_blocked', 'bearing_wear', 'rotor_unbalance', 'communication_loss'],
  'CT-401': ['cooler_fan_failure', 'communication_loss'],
  'T-401': ['sensor_drift', 'communication_loss'],
};

function targetFor(fault: FaultType, equipment: string, registry: Registry): string {
  if (fault.target === 'machine') return registry.machines.find((m) => m.equipment === equipment)?.id ?? '';
  if (fault.target === 'equipment') return equipment;
  if (fault.target === 'signal') {
    return registry.signals.find((s) => s.equipment === equipment && s.unit === '°C')?.id ?? '';
  }
  return '';
}

/** Inject and clear faults on one machine. */
export function Faults({ equipment }: { equipment: string }) {
  const registry = useLive((state) => state.registry)!;
  const cell = useLive((state) => state.readings?.cell);
  const [kind, setKind] = useState('');
  const [severity, setSeverity] = useState(80);
  const { run, error } = useAction();
  if (!cell) return null;

  const offered = (OFFERED[equipment] ?? []).map((id) => registry.faults.find((f) => f.id === id)!);
  const chosen = offered.find((fault) => fault.id === kind) ?? offered[0]!;
  const motor = registry.machines.find((machine) => machine.equipment === equipment);
  const view = cell.machines.find((machine) => machine.id === motor?.id);
  const active = cell.faults.filter((fault) =>
    offered.some((one) => one.id === fault.kind)
    && fault.target === targetFor(registry.faults.find((f) => f.id === fault.kind)!, equipment, registry));

  return (
    <section className="faults">
      <h3>Faults</h3>
      {active.map((fault) => (
        <div className="fault-active" key={fault.kind + fault.target}>
          <span>
            {faultLabel(fault, registry)}
            <small>{Math.round(fault.level * 100)} % severity</small>
          </span>
          <button type="button" onClick={() => run(() => api.act({ type: 'clear_fault', kind: fault.kind, target: fault.target }))}>
            Clear
          </button>
        </div>
      ))}
      {view?.tripped && (
        <div className="fault-active">
          <span>{motor!.id} tripped<small>Winding reached {motor!.trip_temperature} °C</small></span>
          <button type="button" onClick={() => run(() => api.act({ type: 'reset_trips' }))}>Reset all trips</button>
        </div>
      )}
      {view && view.life_used > 0.05 && (
        <div className="fault-active">
          <span>{motor!.id} bearing<small>{Math.round(view.life_used * 100)} % of rated life used</small></span>
          <button type="button" onClick={() => run(() => api.act({ type: 'replace_bearing', machine: motor!.id }))}>
            Replace bearing
          </button>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => api.act({
            type: 'fault', kind: chosen.id, target: targetFor(chosen, equipment, registry),
            severity: severity / 100, ramp: 30,
          }));
        }}
      >
        <label>
          Fault
          <select value={chosen.id} onChange={(event) => setKind(event.target.value)}>
            {offered.map((fault) => <option key={fault.id} value={fault.id}>{fault.name}</option>)}
          </select>
        </label>
        {/* A link is up or down, so only the other faults have a severity. */}
        {chosen.id !== 'communication_loss' && <label>
          Severity <output>{severity} %</output>
          <input type="range" min={10} max={100} step={10} value={severity} onChange={(event) => setSeverity(Number(event.target.value))} />
        </label>}
        <p className="hint">{chosen.mechanism}. Builds up over {duration(30)}.</p>
        <button type="submit">Inject fault</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
