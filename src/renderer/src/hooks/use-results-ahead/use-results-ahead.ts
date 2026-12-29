import { useEffect } from 'react';

import type { EventSession } from '../../../../shared/types';
import { readResult } from '../use-result/results-read.ts';

/**
 * Reads what an event's sessions archived as its page opens, so moving between
 * them shows each result at once.
 * @param sessions The event's sessions, or nothing until they are read
 */
export const useResultsAhead = (sessions: readonly EventSession[] | undefined): void => {
  // A simulated session archived nothing.
  const files = (sessions ?? []).flatMap(({ record }) => (record?.archive ? [record.archive] : [])).join('\n');

  useEffect(() => {
    if (files === '') return;

    // One that cannot be read says so once its session is opened.
    for (const file of files.split('\n')) readResult(file).catch(() => undefined);
  }, [files]);
};
