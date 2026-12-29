import {
  beforeEach, describe, expect, it, jest,
} from '@jest/globals';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { packed } from './fixtures.ts';
import { takesShifter } from '../car-gearbox.ts';

jest.mock('node:fs/promises');

const CAR = path.join('D:\\ac\\content', 'cars', 'my_car');

/**
 * Serves a car's files.
 * @param files What each holds, by its path inside the car's folder
 */
const serve = (files: Record<string, string | Buffer>): void => {
  jest.mocked(readFile).mockImplementation((async (file: unknown) => {
    const held = files[path.relative(CAR, String(file)).replaceAll('\\', '/')];
    if (held === undefined) throw new Error('ENOENT');

    return held;
  }) as typeof readFile);
};

describe('core/car-gearbox', () => {
  describe('takesShifter', () => {
    beforeEach(() => serve({}));

    it('reads a car that ships unpacked', async () => {
      serve({ 'data/drivetrain.ini': '[GEARBOX]\nSUPPORTS_SHIFTER=1 ; an H pattern\n' });

      expect(await takesShifter('D:\\ac\\content', 'my_car')).toBe(true);
    });

    it('reads a packed car', async () => {
      serve({ 'data.acd': packed('my_car', { 'drivetrain.ini': '[GEARBOX]\nSUPPORTS_SHIFTER=0\n' }) });

      expect(await takesShifter('D:\\ac\\content', 'my_car')).toBe(false);
    });

    it('takes the unpacked data over the packed, as the game does', async () => {
      serve({
        'data/drivetrain.ini': '[GEARBOX]\nSUPPORTS_SHIFTER=0\n',
        'data.acd': packed('my_car', { 'drivetrain.ini': '[GEARBOX]\nSUPPORTS_SHIFTER=1\n' }),
      });

      expect(await takesShifter('D:\\ac\\content', 'my_car')).toBe(false);
    });

    it('cannot tell for a car with no data, or data that leaves it out', async () => {
      expect(await takesShifter('D:\\ac\\content', 'my_car')).toBeNull();

      serve({ 'data/drivetrain.ini': '[GEARBOX]\nCOUNT=6\n' });
      expect(await takesShifter('D:\\ac\\content', 'my_car')).toBeNull();
    });
  });
});
