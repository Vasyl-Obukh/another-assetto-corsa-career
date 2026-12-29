// Whether a car takes an H-shifter, which only its physics data says - nothing
// in ui_car.json does reliably. Read one car at a time when a race asks, rather
// than off every car during a scan: a packed file is megabytes.

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { DATA_DIR, DATA_FILE, DRIVETRAIN_INI } from './constants.ts';
import { unpackFile } from './utils.ts';
import { CARS_DIR } from '../content/constants.ts';
import { parseIni } from '../ini/index.ts';

/**
 * Reads whether a car takes an H-shifter.
 *
 * Paddles and a sequential lever read the same, as no.
 * @param contentDir The AC content directory
 * @param model The car's folder name
 * @returns Whether it does, or null when its data does not read - a mod may
 * lock it
 */
export const takesShifter = async (contentDir: string, model: string): Promise<boolean | null> => {
  const dir = path.join(contentDir, CARS_DIR, model);
  const text = await readFile(path.join(dir, DATA_DIR, DRIVETRAIN_INI), 'latin1')
    .catch(async () => unpackFile(await readFile(path.join(dir, DATA_FILE)), model, DRIVETRAIN_INI))
    .catch(() => null);
  if (text === null) return null;

  const value = Number.parseInt(parseIni(text).GEARBOX?.SUPPORTS_SHIFTER ?? '', 10);

  return Number.isNaN(value) ? null : value === 1;
};
