import { describe, expect, it } from '@jest/globals';

import type { ClutchBinding, InputDevice } from '../../../../../shared/types';
import { followAxes, pressedBy } from '../clutch.ts';
import type { Followed } from '../types.ts';

/**
 * Pedals with two axes, the first never touched.
 * @param value Where the second is
 * @returns The device
 */
const pedals = (value: number): InputDevice => ({
  instance: '{a}', product: '{b}', name: 'Pedals', axes: [0, 1], values: [-1, value],
});

/**
 * Follows the second axis through several places.
 * @param places Where it is, in turn
 * @returns What the last of them came to
 */
const follow = (...places: number[]): Followed => {
  let last: Followed = { tracks: {}, travel: 0, bound: null };
  for (const place of places) last = followAxes(last.tracks, [pedals(place)]);

  return last;
};

const BOUND: ClutchBinding = {
  instance: '{A}', product: '{B}', device: 'Pedals', axle: 1, min: -1, max: 1, gamma: 1,
};

describe('renderer/lib/clutch', () => {
  describe('followAxes', () => {
    it('binds the axis pressed and let go', () => {
      expect(follow(-1, 0.2, 1, 0, -1).bound).toEqual({
        instance: '{a}', product: '{b}', device: 'Pedals', axle: 1, min: -1, max: 1, gamma: 1,
      });
    });

    it('binds one that rests at the far end the other way round', () => {
      expect(follow(1, -1, 1).bound).toMatchObject({ min: 1, max: -1 });
    });

    it('waits while it is still held', () => {
      expect(follow(-1, 1)).toMatchObject({ bound: null, travel: 1 });
      expect(follow(-1, 1, 0.2).bound).toBeNull();
    });

    it('takes no small move for a press', () => {
      expect(follow(-1, -0.4, -1).bound).toBeNull();
    });

    // An axis reads the middle until its device first reports.
    it('starts from the first real place, not from the middle', () => {
      expect(follow(0, -1).bound).toBeNull();
      expect(follow(0, 0, -1, 1, -1).bound).toMatchObject({ min: -1, max: 1 });
    });

    it('follows nothing on a device not read yet', () => {
      expect(followAxes({}, [{ ...pedals(0), values: [] }])).toEqual({ tracks: {}, travel: 0, bound: null });
    });
  });

  describe('pressedBy', () => {
    it('says how far along its travel it is', () => {
      expect(pressedBy(BOUND, [pedals(-1)])).toBe(0);
      expect(pressedBy(BOUND, [pedals(0)])).toBe(0.5);
      expect(pressedBy({ ...BOUND, min: 1, max: -1 }, [pedals(-1)])).toBe(1);
    });

    it('stays within its travel when the axis goes past it', () => {
      expect(pressedBy({ ...BOUND, min: -0.5, max: 0.5 }, [pedals(1)])).toBe(1);
      expect(pressedBy({ ...BOUND, min: -0.5, max: 0.5 }, [pedals(-1)])).toBe(0);
    });

    it('finds a device plugged in elsewhere by its kind', () => {
      expect(pressedBy({ ...BOUND, instance: '{gone}' }, [pedals(1)])).toBe(1);
    });

    it('is not pressed where it is not read, or has no travel', () => {
      expect(pressedBy(BOUND, [])).toBe(0);
      expect(pressedBy({ ...BOUND, min: 1, max: 1 }, [pedals(1)])).toBe(0);
    });
  });
});
