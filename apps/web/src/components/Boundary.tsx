import { Component } from 'react';
import type { ReactNode } from 'react';

const hasWebGL = (() => {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
})();

/** The panels work without 3D, so a missing or broken GPU only costs the picture. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: !hasWebGL };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="no-3d">
        <p>The 3D view needs WebGL 2, which this browser does not offer.</p>
        <p>Readings, faults and charts still work. Select a machine in the equipment list.</p>
      </div>
    );
  }
}
