import { AXIS_SPAN } from './constants.ts';
import type { InputDevice } from '../../shared/types/index.ts';

/**
 * Takes in one line the reader printed.
 * @param devices The devices as known so far, by the reader's own number
 * @param line The line
 * @returns The devices with it taken in, the same ones when it says nothing new
 */
export const withLine = (
  devices: ReadonlyMap<string, InputDevice>,
  line: string,
): ReadonlyMap<string, InputDevice> => {
  const [kind, index, ...rest] = line.split('\t');
  const device = devices.get(index);

  if (kind === 'D') {
    const [instance, product, name] = rest;

    return new Map(devices).set(index, {
      instance, product, name, axes: [], values: [],
    });
  }
  if (kind === 'A' && device) {
    return new Map(devices).set(index, { ...device, axes: [...device.axes, Number(rest[0])] });
  }
  if (kind === 'V' && device) {
    const values = rest[0].split(',').map((one) => (Number(one) / AXIS_SPAN) * 2 - 1);

    return new Map(devices).set(index, { ...device, values });
  }

  return devices;
};
