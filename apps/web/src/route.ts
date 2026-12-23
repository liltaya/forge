import { useSyncExternalStore } from 'react';

// Hash routes, like the portfolio site, so the built files work from any path.
export type Screen = 'overview' | 'inspect' | 'telemetry' | 'lab';

export interface Route {
  screen: Screen;
  equipment: string;
}

export const DEFAULT_EQUIPMENT = 'P-401';

export function parse(hash: string): Route {
  const [screen = '', equipment = ''] = hash.replace(/^#\/?/, '').split('/');
  const known = ['overview', 'inspect', 'telemetry', 'lab'].includes(screen);
  return {
    screen: known ? (screen as Screen) : 'overview',
    equipment: decodeURIComponent(equipment) || DEFAULT_EQUIPMENT,
  };
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};

export function useRoute(): Route {
  return parse(useSyncExternalStore(subscribe, () => location.hash));
}

export const go = (hash: string) => { location.hash = hash; };
