// Reading a jump start penalty off disk. Shared because race.ini is written
// from it and the editor shows it, and both must read an old file alike.

import { JUMP_START_PENALTIES } from '../../constants/series.ts';
import type { JumpStartPenalty } from '../../types/index.ts';
import { memberOf } from '../coerce/index.ts';

/**
 * Reads a jump start penalty, whatever wrote it.
 *
 * Files and careers written before the penalty was a choice hold a number of
 * seconds, which was always meant as a drive-through.
 * @param value The stored penalty
 * @returns The penalty, or undefined where none is stated
 */
export const readJumpStart = (value: unknown): JumpStartPenalty | undefined => {
  if (typeof value === 'number') return value > 0 ? 'drive-through' : undefined;

  return memberOf(value, JUMP_START_PENALTIES);
};
