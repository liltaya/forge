import { api } from '@backend';
import { useEffect } from 'react';
import { TopBar } from './components/TopBar';
import { connect, useLive } from './live';
import { useRoute } from './route';
import { Energy } from './screens/Energy';
import { Inspector } from './screens/Inspector';
import { Lab } from './screens/Lab';
import { Overview } from './screens/Overview';
import { Telemetry } from './screens/Telemetry';

const TITLES = { overview: 'Overview', inspect: 'Inspector', telemetry: 'Telemetry', energy: 'Energy', lab: 'Scenario lab' };

export function App() {
  const { screen, equipment } = useRoute();
  const ready = useLive((state) => state.registry !== null);
  useEffect(connect, []);
  useEffect(() => { document.title = `${TITLES[screen]} | FORGE`; }, [screen]);

  return (
    <div className="app">
      <TopBar />
      {!ready ? <Waiting />
        : screen === 'overview' ? <Overview />
          : screen === 'inspect' ? <Inspector equipment={equipment} />
            : screen === 'telemetry' ? <Telemetry />
              : screen === 'energy' ? <Energy />
                : <Lab />}
    </div>
  );
}

function Waiting() {
  return (
    <main className="waiting">
      {api.notice ? <h1>Loading the simulation</h1> : (
        <>
          <h1>Waiting for the simulation server</h1>
          <p>This page connects by itself once the server runs. Start it from the repository with:</p>
          <pre>forge serve</pre>
        </>
      )}
    </main>
  );
}
