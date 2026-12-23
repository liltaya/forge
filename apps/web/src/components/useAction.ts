import { useCallback, useState } from 'react';

/** Runs a request and keeps its error message until the next one. */
export function useAction() {
  const [error, setError] = useState('');
  const run = useCallback(async <T>(task: () => Promise<T>): Promise<T | undefined> => {
    setError('');
    try {
      return await task();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The request failed');
      return undefined;
    }
  }, []);
  return { run, error };
}
