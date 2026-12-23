// What the person is looking at: selection, overlay, camera and picture quality.
import { create } from 'zustand';

export type Overlay = 'none' | 'temperature' | 'energy' | 'flow' | 'sensors';
export type CameraMode = 'orbit' | 'isometric' | 'walk';
export type Quality = 'high' | 'low';

interface ViewState {
  selected: string | null;
  overlay: Overlay;
  camera: CameraMode;
  quality: Quality;
  // Raised to ask the camera to return to its preset.
  recentre: number;
}

const stored = (() => {
  try {
    return localStorage.getItem('forge.quality');
  } catch {
    return null;
  }
})();

export const useView = create<ViewState>(() => ({
  selected: null,
  overlay: 'none',
  camera: 'orbit',
  quality: stored === 'low' ? 'low' : 'high',
  recentre: 0,
}));

export const view = {
  select: (selected: string | null) =>
    useView.setState((state) => ({ selected, recentre: state.recentre + 1 })),
  overlay: (overlay: Overlay) => useView.setState({ overlay }),
  camera: (camera: CameraMode) =>
    useView.setState((state) => ({ camera, recentre: state.recentre + 1 })),
  recentre: () => useView.setState((state) => ({ recentre: state.recentre + 1 })),
  quality: (quality: Quality) => {
    try {
      localStorage.setItem('forge.quality', quality);
    } catch {
      // Private mode: the choice lasts until the page closes.
    }
    useView.setState({ quality });
  },
};
