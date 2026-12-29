import type { ClutchBinding } from '../../../shared/types/index.ts';

/**
 * A controls.ini with a wheel and pedals listed, the clutch on the pedals.
 */
export const CONTROLS = [
  '[HEADER]', 'INPUT_METHOD=WHEEL', '',
  '[CONTROLLERS]',
  'CON0=Wheel Base', '__IGUID0={AAAA}', 'PGUID0={AA00}',
  'CON1=Pedals', '__IGUID1={BBBB}', 'PGUID1={BB00}', '',
  '[CLUTCH]', 'AXLE=2', 'GAMMA=1.4', 'JOY=1', 'MAX=1', 'MIN=-0.9', '',
  '[HANDBRAKE]', 'JOY=-1', '',
].join('\r\n');

/**
 * A clutch on the wheel that file lists.
 * @param over What to change about it
 * @returns The clutch
 */
export const wheelClutch = (over: Partial<ClutchBinding> = {}): ClutchBinding => ({
  instance: '{aaaa}', product: '{aa00}', device: 'Wheel Base', axle: 5, min: 1, max: -1, gamma: 1, ...over,
});
