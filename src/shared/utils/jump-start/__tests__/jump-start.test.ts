import { describe, expect, it } from '@jest/globals';

import { JUMP_START_PENALTIES } from '../../../constants/index.ts';
import { readJumpStart } from '../jump-start.ts';

describe('shared/utils/jump-start', () => {
  describe('readJumpStart', () => {
    it('reads every penalty there is', () => {
      expect(JUMP_START_PENALTIES.map(readJumpStart)).toEqual(['none', 'drive-through', 'pits']);
    });

    // Files written before the penalty was a choice hold seconds.
    it('reads a length in seconds as a drive-through, and none of it as unstated', () => {
      expect(readJumpStart(10)).toBe('drive-through');
      expect(readJumpStart(0)).toBeUndefined();
    });

    it('is unstated for anything else', () => {
      expect(readJumpStart(undefined)).toBeUndefined();
      expect(readJumpStart('stop-and-go')).toBeUndefined();
    });
  });
});
