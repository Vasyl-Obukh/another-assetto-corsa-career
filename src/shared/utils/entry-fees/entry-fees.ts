// What entering a round costs a class, out of the three places a championship
// may say it. Shared because main charges it and every screen that offers a
// way in says what it comes to.

import type { Championship } from '../../types/index.ts';
import { historicScale, prizeTable } from '../prizes/index.ts';

/**
 * What entering one round of a championship in one class costs: the round's
 * own fee where it states one, else the class's, else the championship's.
 * @param series The championship
 * @param round The round, by its id
 * @param entry The class entry, by its id
 * @returns The fee, or undefined where nothing states one
 */
export const entryFeeOf = (series: Championship, round: string, entry: string): number | undefined => (
  series.rounds.find((one) => one.id === round)?.entryFee
  ?? series.entries.find((one) => one.id === entry)?.entryFee
  ?? series.entryFee
);

/**
 * What entering a historic event without an invitation costs in one of its
 * classes, scaled to the rung it is raced from as its purse is.
 * @param event The historic event
 * @param entry The class entry, by its id
 * @param rung The rung it is raced from, 1 being the top - absent for the fee
 * as written
 * @returns The fee, 0 where entering costs nothing
 */
export const historicFeeOf = (event: Championship, entry: string, rung?: number): number => {
  const fee = entryFeeOf(event, event.rounds[0]?.id ?? '', entry) ?? 0;
  const held = event.entries.find((one) => one.id === entry);
  if (rung === undefined || !held) return fee;

  return Math.round(fee * historicScale(held.ladder.tier, rung, prizeTable(event, entry, 'positions')[0] ?? 0));
};
