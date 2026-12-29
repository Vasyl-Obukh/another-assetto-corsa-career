import type { ClutchChoice, ClutchInput } from '../types/clutch.ts';

/**
 * Both clutches, in the order they are shown.
 */
export const CLUTCH_INPUTS: readonly ClutchInput[] = ['pedals', 'wheel'];

/**
 * Everything a race may be asked to be driven with, in the order offered.
 */
export const CLUTCH_CHOICES: readonly ClutchChoice[] = ['auto', 'pedals', 'wheel'];

/**
 * How many axes Assetto Corsa reads off one device.
 */
export const DEVICE_AXES = 8;
