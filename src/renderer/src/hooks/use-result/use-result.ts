import { useEffect, useState } from 'react';

import { readResult, resultRead } from './results-read.ts';
import type { ResultDetail, ResultState } from './types.ts';
import { toDisplayableError } from '@/lib/ipc';

export type { ResultDetail } from './types.ts';

/**
 * Loads one archived result.
 *
 * An archive never changes once written, so unlike the content hooks there is
 * nothing to subscribe to: the only reason to read it again is the route
 * naming a different file.
 * @param file The archive's file name, from the route, or null where nothing
 * was archived - a simulated session - which reads nothing
 * @returns The record and what is stopping it loading
 */
export const useResult = (file: string | null): ResultDetail => {
  // Keyed by the file the state was loaded for, so the record of the previous
  // route is never rendered as this one's while the new read is in flight.
  const [state, setState] = useState<ResultState>({ key: '', record: null, error: null });

  const own = file !== null && state.key === file;
  // One already read is there on the first render, with nothing to wait for.
  const record = file === null ? null : resultRead(file) ?? (own ? state.record : null);

  useEffect(() => {
    if (file === null) return undefined;

    let live = true;

    readResult(file).then(
      (next) => { if (live) setState({ key: file, record: next, error: null }); },
      (thrown: unknown) => {
        if (live) setState({ key: file, record: null, error: toDisplayableError(thrown) });
      },
    );

    return () => { live = false; };
  }, [file]);

  return {
    record,
    loading: file !== null && !own && record === null,
    error: own ? state.error : null,
    dismissError: () => setState((prev) => ({ ...prev, error: null })),
  };
};
