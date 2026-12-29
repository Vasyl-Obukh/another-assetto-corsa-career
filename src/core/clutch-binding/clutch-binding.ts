// The clutch Content Manager has bound, and swapping ours in for a race.
//
// Measured: Content Manager reads controls.ini afresh at launch and keeps the
// clutch it finds, and one already open reloads the file within a second of it
// changing. The file is the player's own, so only the clutch's keys are touched
// and every other byte is left as it was.

import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { CLUTCH_SECTION, CONTROLS_BACKUP, CONTROLS_INI } from './constants.ts';
import type { ClutchSwap } from './types.ts';
import { holdsClutch, readBoundClutch, swapClutch } from './utils.ts';
import type { ClutchBinding } from '../../shared/types/index.ts';
import { patchIni } from '../ini/index.ts';

// Read and written as latin1 whatever it is, so every byte comes back the same.
const ENCODING = 'latin1';

/**
 * Replaces a controls file whole, since one cut short would lose every control
 * the player has bound. Content Manager notices a rename as it does a write.
 * @param file The file
 * @param text What it is to hold
 * @returns Resolves once it is in place
 */
const replaceFile = async (file: string, text: string): Promise<void> => {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text, ENCODING);
  await rename(tmp, file);
};

/**
 * Reads the clutch the player has bound in Content Manager.
 * @param cfgDir The folder controls.ini is in
 * @param swap The swap in place now, if any, which is seen through to theirs
 * @returns The clutch, or null when none is bound or there is no such file
 */
export const boundClutch = async (cfgDir: string, swap: ClutchSwap | null): Promise<ClutchBinding | null> => {
  const text = await readFile(path.join(cfgDir, CONTROLS_INI), 'utf8').catch(() => null);
  if (text === null) return null;

  return readBoundClutch(
    swap && holdsClutch(text, swap.written) ? patchIni(text, CLUTCH_SECTION, swap.original) : text,
  );
};

/**
 * Puts a clutch in Content Manager's place for it.
 * @param cfgDir The folder controls.ini is in
 * @param binding The clutch
 * @param keep Called with what it replaces before anything is written, so it
 * can be put back whatever happens next - when it throws, nothing is
 * @returns True when the file changed, false when that clutch was there already
 */
export const applyClutch = async (
  cfgDir: string,
  binding: ClutchBinding,
  keep: (swap: ClutchSwap) => Promise<void>,
): Promise<boolean> => {
  const file = path.join(cfgDir, CONTROLS_INI);
  // The file is UTF-8, and a name goes into it as the bytes of that.
  const device = Buffer.from(binding.device, 'utf8').toString(ENCODING);
  const swapped = swapClutch(await readFile(file, ENCODING), { ...binding, device });
  if (!swapped) return false;

  await keep(swapped.swap);
  await replaceFile(file, swapped.text);

  return true;
};

/**
 * Puts the player's own clutch back, unless they have bound another since.
 * @param cfgDir The folder controls.ini is in
 * @param swap What was swapped
 * @returns Resolves once done
 * @throws When a file there could not be read or written, with the swap still
 * needed to try again
 */
export const restoreClutch = async (cfgDir: string, { original, written }: ClutchSwap): Promise<void> => {
  await Promise.all([CONTROLS_INI, CONTROLS_BACKUP].map(async (name) => {
    const file = path.join(cfgDir, name);
    const text = await readFile(file, ENCODING).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    });
    if (text === null || !holdsClutch(text, written)) return;

    await replaceFile(file, patchIni(text, CLUTCH_SECTION, original));
  }));
};
