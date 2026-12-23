// Instrument positions relative to each machine, with ISA letter codes: T
// temperature, P pressure, F flow, V vibration, I current, S speed; E element,
// T transmitter.
import type { Vec } from './geometry';
import type { EquipmentId } from './layout';

export interface SensorMark {
  name: string;
  equipment: EquipmentId;
  at: Vec;
  signals: string[];
}

export const SENSORS: SensorMark[] = [
  { name: 'ST-101', equipment: 'CV-101', at: [-5.8, 0.8, 0.4], signals: ['CV-101.belt_speed'] },
  { name: 'TE-101', equipment: 'CV-101', at: [5.4, 0.93, 0.5], signals: ['CV-101.winding_temp'] },
  { name: 'VT-101', equipment: 'CV-101', at: [5.68, 0.72, 0.6], signals: ['CV-101.vibration'] },
  { name: 'IT-101', equipment: 'CV-101', at: [5.25, 0.98, 0.42], signals: ['CV-101.current', 'CV-101.power'] },
  { name: 'TE-302', equipment: 'PR-301', at: [0.38, 0.88, 0.42], signals: ['PR-301.die_temp'] },
  { name: 'ZT-301', equipment: 'PR-301', at: [0.8, 1.75, 0.68], signals: ['PR-301.ram_travel'] },
  { name: 'PT-301', equipment: 'HPU-301', at: [0.42, 1.12, 0.3], signals: ['HPU-301.pressure'] },
  { name: 'TE-303', equipment: 'HPU-301', at: [-0.25, 0.5, 0.5], signals: ['HPU-301.oil_temp'] },
  { name: 'TE-301', equipment: 'HPU-301', at: [-0.3, 1.2, 0], signals: ['HPU-301.winding_temp'] },
  { name: 'VT-301', equipment: 'HPU-301', at: [-0.02, 1.06, 0.2], signals: ['HPU-301.vibration'] },
  { name: 'FT-401', equipment: 'P-401', at: [0.3, 1.18, -0.137], signals: ['P-401.flow'] },
  { name: 'PT-401', equipment: 'P-401', at: [0.62, 0.52, 0], signals: ['P-401.suction_pressure'] },
  { name: 'PT-402', equipment: 'P-401', at: [0.3, 0.86, -0.02], signals: ['P-401.discharge_pressure'] },
  { name: 'TE-401', equipment: 'P-401', at: [-0.15, 0.57, 0], signals: ['P-401.winding_temp'] },
  { name: 'VT-401', equipment: 'P-401', at: [0.16, 0.44, 0.14], signals: ['P-401.vibration'] },
  { name: 'TE-402', equipment: 'CT-401', at: [0.85, 0.36, 0.2], signals: ['CT-401.outlet_temp'] },
  { name: 'ST-401', equipment: 'CT-401', at: [0, 1.9, 0], signals: ['CT-401.fan_speed'] },
  { name: 'TE-403', equipment: 'T-401', at: [0.36, 0.95, 0.1], signals: ['T-401.temp'] },
];
