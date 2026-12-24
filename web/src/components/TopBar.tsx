import { api } from '@backend';
import { useState } from 'react';
import { clock } from '../format';
import { useLive } from '../live';
import { useRoute } from '../route';
import type { Screen } from '../route';
import { useAction } from './useAction';
import { Icon } from './Icon';

const SCREENS: [Screen, string][] = [
  ['overview', 'Overview'],
  ['inspect', 'Inspector'],
  ['telemetry', 'Telemetry'],
  ['energy', 'Energy'],
  ['lab', 'Scenario lab'],
];
const SPEEDS = [1, 5, 20, 60, 200];

function Wordmark() {
  return (
    <svg className="wordmark-sign" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M5 4h22v6H11.5v4H23v5.6H11.5V28H5Z" />
      <path className="wordmark-spark" d="M18 22.2h9V28h-9Z" />
    </svg>
  );
}

export function TopBar() {
  const { screen, equipment } = useRoute();
  const status = useLive((state) => state.status);
  const frame = useLive((state) => state.readings);
  const { run, error } = useAction();
  const [busy, setBusy] = useState(false);

  const newSession = async () => {
    setBusy(true);
    await run(api.reset);
    setBusy(false);
  };

  return (
    <header className="topbar">
      <a className="wordmark" href="#/overview" aria-label="FORGE overview">
        <Wordmark />FORGE
      </a>
      <nav aria-label="Screens">
        {SCREENS.filter(([id]) => api.screens.includes(id)).map(([id, label]) => (
          <a
            key={id} href={id === 'inspect' ? `#/inspect/${equipment}` : `#/${id}`}
            aria-current={screen === id ? 'page' : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      {api.notice && <a className="topbar-notice" href={api.notice.href}>{api.notice.text}</a>}
      <div className="topbar-state">
        <span role="status">
          {status === 'lost' && <span className="topbar-lost">Connection lost, trying again</span>}
          {status === 'connecting' && 'Connecting'}
          {status === 'open' && frame?.full && <span className="topbar-lost">24 hours simulated, start a new session</span>}
          {status === 'open' && frame?.problem && <span className="topbar-lost">{frame.problem}</span>}
          {error && <span className="topbar-lost">{error}</span>}
        </span>
        {status === 'open' && frame && (
          <>
            <span className="topbar-session">Session {frame.session}</span>
            <span className="topbar-clock" title="Simulated time">{clock(frame.t)}</span>
          </>
        )}
      </div>
      <div className="transport" role="group" aria-label="Simulation">
        <button
          type="button" className="button-primary" disabled={!frame || frame.full}
          onClick={() => run(() => api.run(!frame!.running))}
        >
          <Icon name={frame?.running ? 'pause' : 'play'} />
          {frame?.running ? 'Pause' : 'Run'}
        </button>
        <button
          type="button" disabled={!frame || frame.running} title="Advance one simulated second"
          onClick={() => run(() => api.step(1))}
        >
          <Icon name="step" />1 s
        </button>
        <label className="transport-speed">
          <span className="sr">Speed</span>
          <select
            value={frame?.speed ?? 1} disabled={!frame}
            onChange={(event) => run(() => api.speed(Number(event.target.value)))}
          >
            {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}× speed</option>)}
            {frame && !SPEEDS.includes(frame.speed) && (
              <option value={frame.speed}>{frame.speed}× speed</option>
            )}
          </select>
        </label>
        <button type="button" disabled={!frame || busy} onClick={newSession}>
          {busy ? 'Starting' : 'New session'}
        </button>
      </div>
    </header>
  );
}
