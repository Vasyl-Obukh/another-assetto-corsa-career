import {
  CLUTCH_DEFAULTS, CLUTCH_KEYS, CLUTCH_SECTION, CONTROLLERS_SECTION,
} from './constants.ts';
import type { ClutchSwap } from './types.ts';
import { DEVICE_AXES } from '../../shared/constants/clutch.ts';
import type { ClutchBinding } from '../../shared/types/index.ts';
import { parseIni, patchIni } from '../ini/index.ts';
import type { IniSection } from '../ini/index.ts';

/**
 * Whether two ids of a device are the same one, however they are cased.
 * @param left One id, or nothing
 * @param right The other
 * @returns True when they are
 */
const sameId = (left: string | undefined, right: string): boolean => left?.toLowerCase() === right.toLowerCase();

/**
 * Which number a file lists a device under: the very one, else one of its kind.
 * @param controllers The [CONTROLLERS] section
 * @param binding The clutch on it
 * @returns Its number, or null when the file does not list it
 */
const controllerOf = (controllers: IniSection, binding: ClutchBinding): number | null => {
  const listed = Object.keys(controllers).flatMap((key) => {
    const match = /^CON(\d+)$/.exec(key);

    return match ? [Number(match[1])] : [];
  });

  return listed.find((one) => sameId(controllers[`__IGUID${one}`], binding.instance))
    ?? listed.find((one) => sameId(controllers[`PGUID${one}`], binding.product))
    ?? null;
};

/**
 * Reads the clutch a file has bound.
 * @param text The file
 * @returns The clutch, or null when none is
 */
export const readBoundClutch = (text: string): ClutchBinding | null => {
  const ini = parseIni(text);
  const clutch = ini[CLUTCH_SECTION] ?? {};
  const controllers = ini[CONTROLLERS_SECTION] ?? {};
  const axle = Number(clutch.AXLE ?? -1);
  const joy = Number(clutch.JOY ?? -1);
  const device = controllers[`CON${joy}`];
  if (!device || !Number.isInteger(axle) || axle < 0 || axle >= DEVICE_AXES) return null;

  /**
   * Reads one figure of the clutch.
   * @param value The figure as written
   * @param fallback What Assetto Corsa takes when it is missing
   * @returns The figure
   */
  const figure = (value: string | undefined, fallback: number): number => {
    const read = Number.parseFloat(value ?? '');

    return Number.isFinite(read) ? read : fallback;
  };

  return {
    instance: controllers[`__IGUID${joy}`] ?? '',
    product: controllers[`PGUID${joy}`] ?? '',
    device,
    axle,
    min: figure(clutch.MIN, -1),
    max: figure(clutch.MAX, 1),
    gamma: figure(clutch.GAMMA, 1),
  };
};

/**
 * The keys of a file's clutch.
 * @param text The file
 * @returns Every one, by name
 */
const clutchKeys = (text: string): Record<string, string> => {
  const clutch = parseIni(text)[CLUTCH_SECTION] ?? {};

  return Object.fromEntries(CLUTCH_KEYS.map((key) => [key, clutch[key] ?? CLUTCH_DEFAULTS[key]]));
};

/**
 * Whether a file's clutch is on the axis some keys name.
 * @param text The file
 * @param keys The keys of a clutch
 * @returns True when it is
 */
export const holdsClutch = (text: string, keys: Record<string, string>): boolean => {
  const clutch = clutchKeys(text);

  return Number(clutch.AXLE) === Number(keys.AXLE) && Number(clutch.JOY) === Number(keys.JOY);
};

/**
 * Puts a clutch into a file, listing its device when the file does not.
 * @param text The file
 * @param binding The clutch
 * @returns The file with it and what it replaced, or null when the file
 * already has it
 */
export const swapClutch = (text: string, binding: ClutchBinding): { text: string; swap: ClutchSwap } | null => {
  const controllers = parseIni(text)[CONTROLLERS_SECTION] ?? {};
  const known = controllerOf(controllers, binding);
  let joy = known ?? 0;
  while (known === null && controllers[`CON${joy}`] !== undefined) joy += 1;

  const original = clutchKeys(text);
  const written = {
    AXLE: String(binding.axle),
    GAMMA: String(binding.gamma),
    JOY: String(joy),
    MAX: String(binding.max),
    MIN: String(binding.min),
  };
  if (CLUTCH_KEYS.every((key) => Number(original[key]) === Number(written[key]))) return null;

  const listed = known === null ? patchIni(text, CONTROLLERS_SECTION, {
    [`CON${joy}`]: binding.device,
    [`__IGUID${joy}`]: binding.instance.toUpperCase(),
    [`PGUID${joy}`]: binding.product,
  }) : text;

  return { text: patchIni(listed, CLUTCH_SECTION, written), swap: { original, written } };
};
