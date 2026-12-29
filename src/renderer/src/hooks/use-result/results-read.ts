// The archives read so far, kept while the window lives. One never changes once
// written, and reading it again would only flash a skeleton in its place.

import { MAX_RESULTS_READ } from './constants.ts';
import type { ResultRecord } from '../../../../shared/types';
import { invoke } from '@/lib/ipc';

const read = new Map<string, ResultRecord>();
const reading = new Map<string, Promise<ResultRecord>>();

/**
 * An archive already read.
 * @param file Its file name
 * @returns Its record, or null when it has not been read
 */
export const resultRead = (file: string): ResultRecord | null => read.get(file) ?? null;

/**
 * Reads an archive, once however many ask for it.
 * @param file Its file name
 * @returns Its record
 */
export const readResult = (file: string): Promise<ResultRecord> => {
  const known = read.get(file);
  if (known) return Promise.resolve(known);

  const under = reading.get(file);
  if (under) return under;

  const asked = invoke('race:result', { file }).then((record) => {
    read.set(file, record);
    if (read.size > MAX_RESULTS_READ) {
      const [oldest] = read.keys();
      read.delete(oldest);
    }

    return record;
  }).finally(() => { reading.delete(file); });
  reading.set(file, asked);

  return asked;
};
