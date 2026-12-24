import type { EnergyReport } from './types';

/** Prices are inputs of the person at the screen. The defaults are examples. */
export interface Tariff {
  energyPrice: number; // per kWh
  demandPrice: number; // per kW of peak demand and month
}

export const EXAMPLE_TARIFF: Tariff = { energyPrice: 0.1, demandPrice: 12 };
const KEY = 'forge.tariff';

export function parseTariff(text: string | null): Tariff {
  try {
    const found = JSON.parse(text ?? '') as Partial<Tariff>;
    const valid = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    if (valid(found.energyPrice) && valid(found.demandPrice)) return found as Tariff;
  } catch { /* nothing stored, or not ours */ }
  return EXAMPLE_TARIFF;
}

// Storage can be switched off in the browser. The tariff then lasts for the visit.
export function loadTariff(): Tariff {
  try { return parseTariff(localStorage.getItem(KEY)); } catch { return EXAMPLE_TARIFF; }
}
export function saveTariff(tariff: Tariff): void {
  try { localStorage.setItem(KEY, JSON.stringify(tariff)); } catch { /* see above */ }
}

export interface Cost {
  energy: number;
  perPart: number | null;
  /** What the peak of this session would cost per month if nothing topped it. */
  demandPerMonth: number | null;
}

export function cost(report: Pick<EnergyReport, 'energy_kwh' | 'parts' | 'peak_kw'>, tariff: Tariff): Cost {
  const energy = report.energy_kwh * tariff.energyPrice;
  return {
    energy,
    perPart: report.parts > 0 ? energy / report.parts : null,
    demandPerMonth: report.peak_kw === null ? null : report.peak_kw * tariff.demandPrice,
  };
}

/** Axis ticks from zero to a round value at or above `highest`. */
export function ticks(highest: number, wanted = 5): number[] {
  if (!(highest > 0)) return [0, 1];
  const rough = highest / wanted;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const count = Math.ceil(highest / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** Round times for a time axis, at most `wanted` of them. */
export function timeTicks(start: number, end: number, wanted = 6): number[] {
  const steps = [60, 300, 600, 900, 1800, 3600, 7200, 14400, 28800];
  const step = steps.find((one) => (end - start) / one <= wanted) ?? 43200;
  const first = Math.ceil(start / step - 1e-9) * step;
  return Array.from({ length: Math.floor((end - first) / step + 1e-9) + 1 }, (_, i) => first + i * step);
}

export function money(value: number | null): string {
  if (value === null) return 'n/a';
  return value >= 100 ? value.toFixed(0) : value >= 0.1 ? value.toFixed(2) : value.toFixed(3);
}
