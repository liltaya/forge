// Bridges engine frames, which arrive every 50 ms, and screen frames. Objects are
// drawn one engine frame late and interpolated in between.
import { useFrame } from '@react-three/fiber';
import type { RootState } from '@react-three/fiber';
import { useLive } from '../live';
import type { CellView, Frame } from '../types';

export interface Moment {
  frame: Frame;
  cell: CellView;
  before: CellView;
  k: number; // 0 at the previous engine frame, 1 at the newest
  dt: number; // s of wall time since the last screen frame
}

export function useCell(update: (moment: Moment, state: RootState) => void): void {
  useFrame((state, delta) => {
    const { frame, previous, receivedAt, interval } = useLive.getState();
    if (!frame) return;
    const age = performance.now() - receivedAt;
    const k = Math.min(1, age / interval);
    update(
      {
        frame, cell: frame.cell, before: (previous ?? frame).cell, k,
        // Without fresh frames nothing is known, so nothing moves.
        dt: frame.running && age < 1000 ? Math.min(delta, 0.1) : 0,
      },
      state,
    );
  });
}

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function signalValue(frame: Frame, id: string): number | null {
  const entry = useLive.getState().signals.get(id);
  return entry ? (frame.values[entry.index] ?? null) : null;
}

/** Shafts turn 30 to 60 times a second, too fast to see. They are drawn slower. */
export const SHAFT_SLOWDOWN = 1 / 20;
