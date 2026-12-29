import { describe, expect, it } from '@jest/globals';

import { packed } from './fixtures.ts';
import { acdKey, unpackFile } from '../utils.ts';

const DRIVETRAIN = '[GEARBOX]\nSUPPORTS_SHIFTER=1\n';

describe('core/car-gearbox/utils', () => {
  describe('acdKey', () => {
    // Keys that opened the real cars' files.
    it.each([
      ['abarth500', '7-248-6-221-246-250-21-49'],
      ['ks_mazda_miata', '181-123-119-57-70-14-64-98'],
      ['ks_porsche_911_gt3_r_2016', '145-191-144-93-26-0-15-55'],
    ])('makes the key %s is packed with', (folder, key) => {
      expect(acdKey(folder)).toBe(key);
    });

    it('takes a folder however it is cased', () => {
      expect(acdKey('Abarth500')).toBe(acdKey('abarth500'));
    });
  });

  describe('unpackFile', () => {
    it('takes one file out from among others', () => {
      const file = packed('my_car', { 'car.ini': '[HEADER]', 'drivetrain.ini': DRIVETRAIN, 'tyres.ini': 'x' });

      expect(unpackFile(file, 'my_car', 'drivetrain.ini')).toBe(DRIVETRAIN);
    });

    it('reads past the header some files open with', () => {
      expect(unpackFile(packed('my_car', { 'drivetrain.ini': DRIVETRAIN }, true), 'my_car', 'drivetrain.ini')).toBe(DRIVETRAIN);
    });

    it('finds a file named in capitals', () => {
      expect(unpackFile(packed('my_car', { 'DRIVETRAIN.INI': DRIVETRAIN }), 'my_car', 'drivetrain.ini')).toBe(DRIVETRAIN);
    });

    it('answers nothing for a file that is not there', () => {
      expect(unpackFile(packed('my_car', { 'car.ini': 'x' }), 'my_car', 'drivetrain.ini')).toBeNull();
      expect(unpackFile(Buffer.alloc(0), 'my_car', 'drivetrain.ini')).toBeNull();
    });

    it('answers nothing for a file cut short, or one that is not packed data at all', () => {
      const whole = packed('my_car', { 'drivetrain.ini': DRIVETRAIN });

      expect(unpackFile(whole.subarray(0, -8), 'my_car', 'drivetrain.ini')).toBeNull();
      expect(unpackFile(Buffer.alloc(64, 0xff), 'my_car', 'drivetrain.ini')).toBeNull();
    });
  });
});
