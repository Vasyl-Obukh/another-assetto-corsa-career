import { describe, expect, it } from '@jest/globals';

import { CONTROLS, wheelClutch } from './fixtures.ts';
import { parseIni } from '../../ini/index.ts';
import { holdsClutch, readBoundClutch, swapClutch } from '../utils.ts';

describe('core/clutch-binding/utils', () => {
  describe('readBoundClutch', () => {
    it('reads the axis, its device and its travel', () => {
      expect(readBoundClutch(CONTROLS)).toEqual({
        instance: '{BBBB}', product: '{BB00}', device: 'Pedals', axle: 2, min: -0.9, max: 1, gamma: 1.4,
      });
    });

    it('takes full, straight travel where the file does not say', () => {
      const bare = CONTROLS.replace('GAMMA=1.4\r\n', '').replace('MAX=1\r\n', '').replace('MIN=-0.9\r\n', '');

      expect(readBoundClutch(bare)).toMatchObject({ min: -1, max: 1, gamma: 1 });
    });

    it.each([
      ['no axis', CONTROLS.replace('AXLE=2', 'AXLE=-1')],
      ['an axis no device has', CONTROLS.replace('AXLE=2', 'AXLE=8')],
      ['a device not listed', CONTROLS.replace('JOY=1', 'JOY=4')],
      ['no clutch at all', ''],
    ])('reads nothing bound for %s', (_, text) => {
      expect(readBoundClutch(text)).toBeNull();
    });
  });

  describe('holdsClutch', () => {
    it('goes by the axis and its device, not by its travel', () => {
      expect(holdsClutch(CONTROLS, { AXLE: '2', JOY: '1', GAMMA: '3' })).toBe(true);
      expect(holdsClutch(CONTROLS, { AXLE: '3', JOY: '1' })).toBe(false);
      expect(holdsClutch(CONTROLS, { AXLE: '2', JOY: '0' })).toBe(false);
    });
  });

  describe('swapClutch', () => {
    it('puts the clutch on the device the file lists, touching nothing else', () => {
      const swapped = swapClutch(CONTROLS, wheelClutch());

      expect(swapped?.text).toBe(CONTROLS.replace(
        'AXLE=2\r\nGAMMA=1.4\r\nJOY=1\r\nMAX=1\r\nMIN=-0.9',
        'AXLE=5\r\nGAMMA=1\r\nJOY=0\r\nMAX=-1\r\nMIN=1',
      ));
      expect(swapped?.swap.original).toEqual({
        AXLE: '2', GAMMA: '1.4', JOY: '1', MAX: '1', MIN: '-0.9',
      });
    });

    it('finds a device plugged in elsewhere by its kind', () => {
      expect(swapClutch(CONTROLS, wheelClutch({ instance: '{CCCC}' }))?.swap.written.JOY).toBe('0');
    });

    it('lists a device the file does not', () => {
      const swapped = swapClutch(CONTROLS, wheelClutch({ instance: '{cccc}', product: '{cc00}', device: 'Other' }));

      expect(parseIni(swapped?.text ?? '').CONTROLLERS).toMatchObject({
        CON1: 'Pedals', CON2: 'Other', __IGUID2: '{CCCC}', PGUID2: '{cc00}',
      });
      expect(swapped?.swap.written.JOY).toBe('2');
    });

    it('changes nothing when the file already has that clutch', () => {
      const same = wheelClutch({
        instance: '{BBBB}', product: '{BB00}', axle: 2, min: -0.9, max: 1, gamma: 1.4,
      });

      expect(swapClutch(CONTROLS, same)).toBeNull();
    });

    // Guards a fix: a stock preset has no GAMMA, and ours stayed behind there
    // once the player's clutch was put back.
    it('keeps what a key the file leaves out meant', () => {
      const swapped = swapClutch(CONTROLS.replace('GAMMA=1.4\r\n', ''), wheelClutch({ gamma: 2 }));

      expect(swapped?.swap.original.GAMMA).toBe('1');
      expect(swapClutch('', wheelClutch())?.swap.original).toMatchObject({ AXLE: '-1', JOY: '-1' });
    });
  });
});
