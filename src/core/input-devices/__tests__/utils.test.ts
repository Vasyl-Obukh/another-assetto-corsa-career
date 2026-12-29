import { describe, expect, it } from '@jest/globals';

import type { InputDevice } from '../../../shared/types/index.ts';
import { withLine } from '../utils.ts';

/**
 * Takes in several lines, one after another.
 * @param lines The lines
 * @returns The devices they come to
 */
const read = (...lines: string[]): ReadonlyMap<string, InputDevice> => (
  lines.reduce<ReadonlyMap<string, InputDevice>>(withLine, new Map())
);

const DEVICE = 'D\t0\taaaa\taa00\tWheel Base';

describe('core/input-devices/utils', () => {
  describe('withLine', () => {
    it('lists a device and the axes it has', () => {
      expect(read(DEVICE, 'A\t0\t0', 'A\t0\t5').get('0')).toEqual({
        instance: 'aaaa', product: 'aa00', name: 'Wheel Base', axes: [0, 5], values: [],
      });
    });

    it('reads where the axes are, from -1 to 1', () => {
      expect(read(DEVICE, 'V\t0\t0,65535').get('0')?.values).toEqual([-1, 1]);
    });

    it('keeps devices apart', () => {
      const devices = read(DEVICE, 'D\t1\tbbbb\tbb00\tPedals', 'A\t1\t2');

      expect(devices.get('0')?.axes).toEqual([]);
      expect(devices.get('1')?.axes).toEqual([2]);
    });

    it('answers the same devices for a line saying nothing new', () => {
      const devices = read(DEVICE);

      for (const line of ['H', 'R', '', 'V\t7\t0,0', 'A\t7\t1']) expect(withLine(devices, line)).toBe(devices);
    });
  });
});
