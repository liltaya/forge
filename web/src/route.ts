import { api } from '@backend';
import { useSyncExternalStore } from 'react';

// Hash routes, like the portfolio site, so the built files work from any path.
export type Screen = 'overview' | 'inspect' | 'telemetry' | 'energy' | 'lab';

interface Route {
  screen: Screen;
  equipment: string;
}

const DEFAULT_EQUIPMENT = 'P-401';

export function parse(hash: string): Route {
  const [screen = '', equipment = ''] = hash.replace(/^#\/?/, '').split('/');
  const known = (api.screens as readonly string[]).includes(screen);
  return {
    screen: known ? (screen as Screen) : 'overview',
    equipment: equipment || DEFAULT_EQUIPMENT,
  };
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};

export function useRoute(): Route {
  return parse(useSyncExternalStore(subscribe, () => location.hash));
}
