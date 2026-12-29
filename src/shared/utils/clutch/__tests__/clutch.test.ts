import { describe, expect, it } from '@jest/globals';

import type { ClutchBinding, ClutchChoice } from '../../../types/index.ts';
import {
  clutchChoice, clutchForCar, clutchReady, readClutchBindings, withClutch,
} from '../clutch.ts';

const BINDING: ClutchBinding = {
  instance: '{A}', product: '{B}', device: 'Pedals', axle: 3, min: 1, max: -1, gamma: 1,
};

describe('shared/utils/clutch', () => {
  describe('clutchChoice', () => {
    it("takes the round's say over the season's, and the season's over Auto", () => {
      expect(clutchChoice({ clutch: 'wheel' }, { clutch: 'pedals' })).toBe('pedals');
      expect(clutchChoice({ clutch: 'wheel' }, { clutch: 'auto' })).toBe('auto');
      expect(clutchChoice({ clutch: 'wheel' }, {})).toBe('wheel');
      expect(clutchChoice({}, {})).toBe('auto');
      expect(clutchChoice(null)).toBe('auto');
    });
  });

  describe('withClutch', () => {
    const value: { id: string; clutch?: ClutchChoice } = { id: 'one', clutch: 'wheel' };

    it('replaces the say', () => {
      expect(withClutch(value, 'pedals')).toEqual({ id: 'one', clutch: 'pedals' });
    });

    it('drops the key to follow again, leaving what it was given alone', () => {
      expect(withClutch(value, null)).toStrictEqual({ id: 'one' });
      expect(value.clutch).toBe('wheel');
    });
  });

  describe('clutchForCar', () => {
    it("takes the pedal for an H-shifter and the wheel's for anything else", () => {
      expect(clutchForCar(true)).toBe('pedals');
      expect(clutchForCar(false)).toBe('wheel');
    });

    it('picks neither for a car it cannot tell of', () => {
      expect(clutchForCar(null)).toBeNull();
    });
  });

  describe('clutchReady', () => {
    it('wants both bound', () => {
      expect(clutchReady({ pedals: BINDING, wheel: BINDING })).toBe(true);
      expect(clutchReady({ pedals: BINDING, wheel: null })).toBe(false);
      expect(clutchReady({ pedals: null, wheel: null })).toBe(false);
    });
  });

  describe('readClutchBindings', () => {
    it('reads each on its own', () => {
      expect(readClutchBindings({ pedals: BINDING })).toEqual({ pedals: BINDING, wheel: null });
    });

    it.each([
      ['no device', { ...BINDING, instance: undefined }],
      ['an axis there is not', { ...BINDING, axle: 8 }],
      ['part of an axis', { ...BINDING, axle: 1.5 }],
      ['no axis', { ...BINDING, axle: undefined }],
      ['something else entirely', 'pedals'],
    ])('reads nothing bound for %s', (_, raw) => {
      expect(readClutchBindings({ pedals: raw }).pedals).toBeNull();
    });

    it('takes full, straight travel where that does not read', () => {
      const raw = {
        ...BINDING, min: 'low', max: 40, gamma: 0,
      };

      expect(readClutchBindings({ wheel: raw }).wheel).toMatchObject({ min: -1, max: 1, gamma: 1 });
    });

    it('reads neither out of a file without them', () => {
      expect(readClutchBindings(undefined)).toEqual({ pedals: null, wheel: null });
    });
  });
});
