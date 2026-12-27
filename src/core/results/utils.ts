import { stat } from 'node:fs/promises';

import { CLOCK_SLACK_SHARE, TIMED_SESSION_TYPES } from './constants.ts';
import { MS_PER_MINUTE } from '../../shared/constants/index.ts';
import type { RaceOut, RaceOutLap, RaceOutSession } from '../../shared/types/index.ts';

/**
 * Reads a file's last modified time.
 * @param file Absolute path to the file
 * @returns Milliseconds since the epoch, or null when the file is not there
 */
export const mtimeOf = async (file: string): Promise<number | null> => {
  try {
    return (await stat(file)).mtimeMs;
  } catch {
    return null;
  }
};

/**
 * Sleeps for a while, or until something pushes onto the wakeup list.
 * @param ms How long to sleep for, in milliseconds
 * @param wakeups Shared list a watcher can call into to cut the sleep short
 * @returns Resolves once the delay elapses or a wakeup fires
 */
export const sleepUntilEvent = (ms: number, wakeups: (() => void)[]): Promise<void> => (
  new Promise((resolve) => {
    const finish = (): void => {
      const index = wakeups.indexOf(finish);
      if (index !== -1) wakeups.splice(index, 1);
      resolve();
    };

    // Left to expire on its own rather than cleared; resolving twice is a no-op
    // and unref keeps a pending timer from holding the process open.
    setTimeout(finish, ms).unref();
    wakeups.push(finish);
  })
);

/**
 * How many distinct, real car indices an order names.
 * @param order The order to count
 * @param size How many cars the field has
 * @returns The count, ignoring duplicates and anything outside the field
 */
const distinctCars = (order: readonly number[], size: number): number => (
  new Set(order.filter((car) => Number.isInteger(car) && car >= 0 && car < size)).size
);

/**
 * Whether an order is a usable permutation of a field of the given size.
 *
 * Guards the two places a bad order would do silent damage: AC's own
 * raceResult, and a grid order stored against a field that has changed since.
 * @param order The order to check
 * @param size How many cars there are
 * @returns True when every car appears exactly once
 */
export const isPermutation = (order: readonly number[] | undefined, size: number): boolean => (
  order !== undefined && order.length === size && distinctCars(order, size) === size
);

/**
 * Whether an order is a usable subset of a field of the given size.
 *
 * The looser sibling of isPermutation, for a qualifying segment: a knockout
 * eliminates, so a segment's classification covers only the cars that were
 * still in it. Every car must still be a real, distinct index - a duplicate or
 * a stray one means the order cannot be mapped back at all.
 *
 * A type guard, so a caller that has checked an order can go on to read it
 * without asking again what to do about a missing one.
 * @param order The order to check
 * @param size How many cars the whole field has
 * @returns True when it names distinct cars of that field, and at least one
 */
export const isDistinctSubset = (
  order: readonly number[] | null | undefined,
  size: number,
): order is readonly number[] => (
  order != null
    && order.length > 0
    && order.length <= size
    && distinctCars(order, size) === order.length
);

/**
 * Reads a race's finishing order.
 *
 * AC's own raceResult when it is a whole permutation of the field, since that
 * cannot inherit a bug in ours; otherwise laps completed then total time.
 * @param session The race session to classify
 * @param size How many cars are in the field
 * @returns Car indices in finishing order
 */
export const finishingOrder = (session: RaceOutSession, size: number): number[] => {
  if (isPermutation(session.raceResult, size)) return [...(session.raceResult ?? [])];

  const laps = session.laps ?? [];
  const ranked = Array.from({ length: size }, (unused, car) => {
    const own = laps.filter((lap) => lap.car === car);

    return {
      car,
      laps: own.length,
      total: own.filter((lap) => lap.time > 0).reduce((sum, lap) => sum + lap.time, 0),
    };
  });

  ranked.sort((left, right) => (
    right.laps - left.laps || left.total - right.total || left.car - right.car
  ));

  return ranked.map((entry) => entry.car);
};

/**
 * How long a lap took, an invalidated one included: its `time` is -1, but its
 * sectors are still written.
 * @param lap The lap
 * @returns Milliseconds
 */
const lapDuration = (lap: RaceOutLap): number => (
  lap.sectors?.length ? lap.sectors.reduce((sum, sector) => sum + sector, 0) : Math.max(lap.time, 0)
);

/**
 * Whether a practice or qualifying ran to the end of its clock, by itself or
 * by the game's skip to the end.
 *
 * Skipping fast-forwards: the other cars go on driving, so they end up with
 * more time on track than has passed, or with laps up to the clock. Closing the
 * game leaves their laps where they stood. The time passed is no proof by
 * itself, since loading and pausing are in it - but with nobody else on track
 * it is all there is, so a skip there goes unseen.
 * @param session The session
 * @param elapsed How long ago the launch went out, in milliseconds
 * @returns True when its clock ran out, or it had none to run out
 */
const clockRanOut = (session: RaceOutSession, elapsed: number): boolean => {
  const length = session.duration * MS_PER_MINUTE;
  if (!(length > 0)) return true;

  const cars = new Map<number, { time: number; longest: number }>();
  for (const lap of session.laps ?? []) {
    if (lap.tyre) {
      const car = cars.get(lap.car) ?? { time: 0, longest: 0 };
      const took = lapDuration(lap);
      cars.set(lap.car, { time: car.time + took, longest: Math.max(car.longest, took) });
    }
  }
  const alone = [...cars.keys()].every((car) => car === 0);
  if (alone && elapsed >= length) return true;

  // The lap a car was on as the clock ran out is not in its laps.
  return [...cars.values()].some(({ time, longest }) => (
    time > elapsed || time + length * CLOCK_SLACK_SHARE + (elapsed >= length ? longest : 0) >= length
  ));
};

/**
 * Whether a launch's result stands. A race always does, however the player left
 * it: AC finishes it without them, and it cannot be skipped. A practice or
 * qualifying has to have run, or been skipped, to the end of its clock.
 * @param raceOut What AC wrote for the launch
 * @param elapsed How long ago the launch went out, in milliseconds
 * @returns True when the result stands
 */
export const sawThrough = (raceOut: RaceOut, elapsed: number): boolean => {
  const session = raceOut.sessions?.at(-1);
  if (!session) return false;

  return !TIMED_SESSION_TYPES.includes(session.type) || clockRanOut(session, elapsed);
};
