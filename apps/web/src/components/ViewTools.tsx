import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import { THERMAL_STOPS } from '../scene/materials';
import { useView, view } from '../view';
import type { CameraMode, Overlay } from '../view';
import { Icon } from './Icon';
import type { IconName } from './Icon';

const OVERLAYS: [Overlay, string, IconName][] = [
  ['temperature', 'Temperature', 'heat'],
  ['energy', 'Power', 'bolt'],
  ['flow', 'Flow', 'flow'],
  ['sensors', 'Sensors', 'sensor'],
];
const CAMERAS: [CameraMode, string, IconName][] = [
  ['orbit', 'Orbit', 'orbit'],
  ['isometric', 'Isometric', 'cube'],
  ['walk', 'Walk through', 'walk'],
];

export function ViewTools({ frame }: { frame: RefObject<HTMLElement | null> }) {
  const { overlay, camera, quality } = useView();
  const [full, setFull] = useState(false);

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  return (
    <>
      <div className="viewtools" role="toolbar" aria-label="View">
        <div role="group" aria-label="Overlay">
          {OVERLAYS.map(([id, label, icon]) => (
            <button key={id} type="button" aria-pressed={overlay === id} onClick={() => view.overlay(overlay === id ? 'none' : id)}>
              <Icon name={icon} />{label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Camera">
          {CAMERAS.map(([id, label, icon]) => (
            <button key={id} type="button" aria-pressed={camera === id} title={label} aria-label={label} onClick={() => view.camera(id)}>
              <Icon name={icon} />
            </button>
          ))}
          <button type="button" title="Whole cell" aria-label="Whole cell" onClick={() => { view.camera('orbit'); view.select(null); }}>
            <Icon name="home" />
          </button>
          <button
            type="button" title="Full screen" aria-label="Full screen" aria-pressed={full}
            onClick={() => void (full ? document.exitFullscreen() : frame.current?.requestFullscreen())}
          >
            <Icon name="full" />
          </button>
          <button type="button" aria-pressed={quality === 'high'} title="Ambient occlusion and sharper shadows"
            onClick={() => view.quality(quality === 'high' ? 'low' : 'high')}>
            Detail
          </button>
        </div>
      </div>
      {overlay === 'temperature' && (
        <div className="scale" role="img" aria-label="Colour scale from 20 to 430 degrees Celsius">
          {THERMAL_STOPS.map(({ t, css }) => <span key={t}><i style={{ background: css }} />{t}</span>)}
          <span className="scale-unit">°C</span>
        </div>
      )}
      {camera === 'walk' && <p className="walk-hint">Drag to look around. Move with W, A, S, D or the arrow keys.</p>}
    </>
  );
}
