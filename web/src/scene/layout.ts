// Where things stand, in metres. x runs along the belt, y up, z towards the viewer.
// The belt, press and tool points match the coordinates in engine/src/plant.cpp.
import type { Vec } from './geometry';

export const POSITION = {
  'CV-101': [5.8, 0, 0],
  'R-201': [3.9, 0, -1.75],
  'R-202': [7.7, 0, -1.75],
  'PR-301': [5.8, 0, -2.75],
  'HPU-301': [9.3, 0, -4.7],
  'P-401': [2.75, 0, -4.55],
  'CT-401': [-1.05, 0, -4.6],
  'T-401': [1.05, 0, -4.75],
} as const satisfies Record<string, Vec>;

export type EquipmentId = keyof typeof POSITION;
export const EQUIPMENT_IDS = Object.keys(POSITION) as EquipmentId[];

export const BELT = { length: 11.6, height: 0.86, width: 0.62 };

/** Footprint [width, depth] and height, for selection, tags and camera framing. */
export const SIZE: Record<EquipmentId, { foot: [number, number]; height: number }> = {
  'CV-101': { foot: [12.3, 1.3], height: 1.15 },
  'R-201': { foot: [1.0, 1.0], height: 2.15 },
  'R-202': { foot: [1.0, 1.0], height: 2.15 },
  'PR-301': { foot: [1.9, 1.6], height: 3.35 },
  'HPU-301': { foot: [2.5, 1.35], height: 1.75 },
  'P-401': { foot: [1.35, 0.75], height: 0.95 },
  'CT-401': { foot: [1.9, 1.5], height: 1.95 },
  'T-401': { foot: [1.0, 1.0], height: 1.65 },
};

/** Camera [position offset] for the machine presets, relative to the machine. */
export const VIEWPOINT: Record<EquipmentId, Vec> = {
  'CV-101': [1.5, 4.2, 8.2],
  'R-201': [-2.6, 2.4, 3.6],
  'R-202': [2.9, 2.4, 3.6],
  'PR-301': [-2.7, 2.6, 5.0],
  'HPU-301': [1.5, 2.3, 3.7],
  'P-401': [1.75, 1.55, 2.25],
  'CT-401': [-1.4, 2.8, 3.8],
  'T-401': [0.6, 2.1, 3.0],
};

/** How much further back a camera must stand when the view is narrower than 16:9. */
export const standBack = (width: number, height: number) => Math.max(1, (16 * height) / (9 * width));

/** Where the hall starts to darken and where it is black, seen from HOME. */
export const FOG = [17, 40] as const; // m

export const HOME = { position: [13.0, 6.3, 10.5] as Vec, target: [5.95, 1.0, -1.85] as Vec };
export const ISO = { position: [25.1, 21.2, 17.6] as Vec, target: [4.75, 1.25, -2.75] as Vec };
