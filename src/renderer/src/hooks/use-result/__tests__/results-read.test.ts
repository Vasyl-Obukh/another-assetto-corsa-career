import {
  beforeEach, describe, expect, it, jest,
} from '@jest/globals';

import { MAX_RESULTS_READ } from '../constants.ts';
import { readResult, resultRead } from '../results-read.ts';
import { invoke } from '@/lib/ipc';

jest.mock('@/lib/ipc', () => ({ invoke: jest.fn() }));

const invokeMock = jest.mocked(invoke) as unknown as jest.Mock<
  (channel: string, request: { file: string }) => Promise<unknown>
>;

// What is read is kept as long as the module, so each test reads files of its own.
describe('renderer/hooks/use-result/results-read', () => {
  beforeEach(() => {
    invokeMock.mockImplementation(async (_, { file }) => ({ file }));
  });

  describe('resultRead', () => {
    it('answers an archive once it has been read', async () => {
      expect(resultRead('one.json')).toBeNull();
      await readResult('one.json');

      expect(resultRead('one.json')).toEqual({ file: 'one.json' });
    });
  });

  describe('readResult', () => {
    it('reads an archive once, however many ask and whenever', async () => {
      await Promise.all([readResult('two.json'), readResult('two.json')]);
      await readResult('two.json');

      expect(invokeMock).toHaveBeenCalledTimes(1);
    });

    it('asks again for one that failed', async () => {
      invokeMock.mockRejectedValueOnce(new Error('EBUSY'));

      await expect(readResult('three.json')).rejects.toThrow('EBUSY');
      expect(resultRead('three.json')).toBeNull();
      await expect(readResult('three.json')).resolves.toEqual({ file: 'three.json' });
    });

    it('lets the oldest go once it holds enough', async () => {
      await readResult('old.json');
      for (let at = 0; at < MAX_RESULTS_READ; at += 1) await readResult(`new-${at}.json`);

      expect(resultRead('old.json')).toBeNull();
      expect(resultRead('new-0.json')).not.toBeNull();
    });
  });
});
