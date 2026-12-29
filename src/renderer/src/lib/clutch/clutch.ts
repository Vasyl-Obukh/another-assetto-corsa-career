// Telling which axis is the clutch by its being pressed and let go.

import {
  FULL_TRAVEL, LET_GO, PRESSED, UNREAD,
} from './constants.ts';
import type { AxisTrack, AxisTracks, Followed } from './types.ts';
import type { ClutchBinding, InputDevice } from '../../../../shared/types';

/**
 * Takes in where one axis is now.
 * @param track How it has moved so far, or nothing yet
 * @param value Where it is
 * @returns How it has moved
 */
const tracked = (track: AxisTrack | undefined, value: number): AxisTrack => {
  // Its first real place, not a move out of the middle.
  const start = !track || (Math.abs(track.from) < UNREAD && track.peak === track.from);
  if (start) return { from: value, peak: value };

  return Math.abs(value - track.from) > Math.abs(track.peak - track.from) ? { ...track, peak: value } : track;
};

/**
 * Follows the axes until one is pressed and let go.
 *
 * Which end it rests at says whether it runs backwards.
 * @param tracks How they have moved so far
 * @param devices Where they are now
 * @returns How they have moved, and the clutch once there is one
 */
export const followAxes = (tracks: AxisTracks, devices: readonly InputDevice[]): Followed => {
  const next: Record<string, AxisTrack> = { ...tracks };
  let travel = 0;
  let bound: ClutchBinding | null = null;

  devices.forEach((device) => device.axes.forEach((axle) => {
    const value = device.values.at(axle);
    if (value === undefined) return;

    const key = `${device.instance}:${axle}`;
    const track = tracked(tracks[key], value);
    next[key] = track;

    const out = Math.abs(track.peak - track.from);
    const now = Math.abs(value - track.from);
    travel = Math.max(travel, now / FULL_TRAVEL);
    if (bound !== null || out < PRESSED * FULL_TRAVEL || now > LET_GO * out) return;

    const backwards = track.peak < track.from;
    bound = {
      instance: device.instance,
      product: device.product,
      device: device.name,
      axle,
      min: backwards ? 1 : -1,
      max: backwards ? -1 : 1,
      gamma: 1,
    };
  }));

  return { tracks: next, travel: Math.min(travel, 1), bound };
};

/**
 * The connected device a clutch is on: the very one, else one of its kind.
 * @param binding The clutch
 * @param devices Every connected device
 * @returns The device, or undefined when it is not connected
 */
const deviceOf = (binding: ClutchBinding, devices: readonly InputDevice[]): InputDevice | undefined => (
  devices.find((one) => one.instance.toLowerCase() === binding.instance.toLowerCase())
  ?? devices.find((one) => one.product.toLowerCase() === binding.product.toLowerCase())
);

/**
 * How far a clutch is pressed.
 * @param binding The clutch
 * @param devices Where every axis is now
 * @returns It, from 0 to 1 - zero for one that is not being read
 */
export const pressedBy = (binding: ClutchBinding, devices: readonly InputDevice[]): number => {
  const value = deviceOf(binding, devices)?.values.at(binding.axle);
  const span = binding.max - binding.min;
  if (value === undefined || span === 0) return 0;

  return Math.min(Math.max((value - binding.min) / span, 0), 1);
};
