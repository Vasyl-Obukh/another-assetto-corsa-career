// The player's two clutches, and which of them a race is driven with. Content
// Manager binds one, so the app keeps both and writes the one a race needs into
// Assetto Corsa's controls.ini for the length of a launch.

/**
 * Where a clutch is.
 */
export type ClutchInput = 'pedals' | 'wheel';

/**
 * What a championship, a round or a race event asks for: one of the two, or
 * the one its car needs.
 */
export type ClutchChoice = 'auto' | ClutchInput;

/**
 * One clutch as bound: an axis of a device, in the terms controls.ini uses.
 */
export interface ClutchBinding {
  /**
   * Which device it is on, as this machine identifies it.
   */
  instance: string;
  /**
   * What kind of device that is, which outlives its being plugged in elsewhere.
   */
  product: string;
  /**
   * What the device calls itself, which controls.ini lists it under.
   */
  device: string;
  /**
   * Which of the device's axes, as Assetto Corsa numbers them.
   */
  axle: number;
  /**
   * Where the axis rests, from -1 to 1. Above `max` for one that runs backwards.
   */
  min: number;
  /**
   * Where the axis is when pressed, from -1 to 1.
   */
  max: number;
  /**
   * How its travel is curved, one for straight.
   */
  gamma: number;
}

/**
 * Both clutches, each null until it is bound.
 */
export type ClutchBindings = Record<ClutchInput, ClutchBinding | null>;

/**
 * Which clutch one round of the career's is driven with, and what decides it.
 */
export interface EventClutch {
  /**
   * What the round itself says, or null where it follows its edition.
   */
  own: ClutchChoice | null;
  /**
   * What its edition says, which the round follows when it says nothing.
   */
  season: ClutchChoice;
}

/**
 * One connected wheel, set of pedals or the like, and where its axes are now.
 */
export interface InputDevice {
  /**
   * Which device it is, as this machine identifies it.
   */
  instance: string;
  /**
   * What kind of device it is.
   */
  product: string;
  /**
   * What it calls itself.
   */
  name: string;
  /**
   * The axes it has, as Assetto Corsa numbers them.
   */
  axes: readonly number[];
  /**
   * Where every axis is, from -1 to 1 and by its number - empty until first read.
   */
  values: readonly number[];
}
