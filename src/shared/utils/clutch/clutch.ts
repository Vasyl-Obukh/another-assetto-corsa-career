// Which clutch a race is driven with. Shared because main writes the answer
// into controls.ini and the renderer shows the same one beforehand.

import { CLUTCH_INPUTS, DEVICE_AXES } from '../../constants/clutch.ts';
import type { SeasonEntry, SeasonEvent } from '../../types/career.ts';
import type {
  ClutchBinding, ClutchBindings, ClutchChoice, ClutchInput,
} from '../../types/clutch.ts';
import { isRecord } from '../coerce/index.ts';

/**
 * What a round asks for: its own say, else its edition's, else Auto.
 * @param entry The edition the career is in
 * @param event The round, when it is one round being asked about
 * @returns The choice
 */
export const clutchChoice = (
  entry?: Pick<SeasonEntry, 'clutch'> | null,
  event?: Pick<SeasonEvent, 'clutch'> | null,
): ClutchChoice => event?.clutch ?? entry?.clutch ?? 'auto';

/**
 * Something with its say on the clutch replaced.
 * @param value The edition, the round or the race
 * @param clutch The choice, or null to follow - which drops the key
 * @returns The same value with its say replaced
 */
export const withClutch = <T extends { clutch?: ClutchChoice }>(value: T, clutch: ClutchChoice | null): T => {
  const { clutch: unused, ...rest } = value;

  return (clutch === null ? rest : { ...rest, clutch }) as T;
};

/**
 * Which clutch a car needs: one taking an H-shifter the pedal, any other the
 * wheel's.
 * @param shifter Whether the car takes an H-shifter, or null when unknown
 * @returns The clutch, or null when it cannot be told
 */
export const clutchForCar = (shifter: boolean | null): ClutchInput | null => {
  if (shifter === null) return null;

  return shifter ? 'pedals' : 'wheel';
};

/**
 * Whether there are two clutches to choose between.
 * @param bindings What the player bound
 * @returns True once both are
 */
export const clutchReady = (bindings: ClutchBindings): boolean => (
  CLUTCH_INPUTS.every((input) => bindings[input] !== null)
);

/**
 * Reads a number within bounds.
 * @param value The value read from disk
 * @param low The lowest it may be
 * @param high The highest it may be
 * @returns The number, or null when it is not one within them
 */
const within = (value: unknown, low: number, high: number): number | null => (
  typeof value === 'number' && value >= low && value <= high ? value : null
);

/**
 * Reads one bound clutch, whole or not at all: half of a binding points nowhere.
 * @param raw The value read from disk
 * @returns The binding, or null when it is not a usable one
 */
const readBinding = (raw: unknown): ClutchBinding | null => {
  if (!isRecord(raw)) return null;

  const { instance, product, device } = raw;
  const axle = within(raw.axle, 0, DEVICE_AXES - 1);
  if (typeof instance !== 'string' || typeof product !== 'string' || typeof device !== 'string') return null;
  if (axle === null || !Number.isInteger(axle)) return null;

  return {
    instance,
    product,
    device,
    axle,
    min: within(raw.min, -1, 1) ?? -1,
    max: within(raw.max, -1, 1) ?? 1,
    gamma: within(raw.gamma, 0.2, 20) ?? 1,
  };
};

/**
 * Reads both of the player's clutches.
 * @param raw The value read from disk
 * @returns Both, null where nothing usable was there
 */
export const readClutchBindings = (raw: unknown): ClutchBindings => {
  const source = isRecord(raw) ? raw : {};

  return { pedals: readBinding(source.pedals), wheel: readBinding(source.wheel) };
};
