import {
  afterEach, beforeEach, describe, expect, it, jest,
} from '@jest/globals';
import { spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';

import type { InputDevice } from '../../../shared/types/index.ts';
import { REPORT_MS } from '../constants.ts';
import { watchInputs } from '../input-devices.ts';

jest.mock('node:child_process');

describe('core/input-devices', () => {
  describe('watchInputs', () => {
    const kill = jest.fn();
    let stdout: PassThrough;
    let reader: EventEmitter;

    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      stdout = new PassThrough();
      reader = Object.assign(new EventEmitter(), { stdout, kill });
      jest.mocked(spawn).mockReturnValue(reader as never);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    /**
     * Prints lines as the reader would, and waits for them to be read.
     * @param lines The lines
     */
    const print = async (...lines: string[]): Promise<void> => {
      stdout.write(`${lines.join('\n')}\n`);
      await new Promise((done) => { setImmediate(done); });
    };

    it('passes on several lines as one report', async () => {
      const listener = jest.fn<(devices: InputDevice[]) => void>();
      const stop = watchInputs(listener);
      await print('D\t0\ta\tb\tPedals', 'A\t0\t0', 'V\t0\t65535');
      expect(listener).not.toHaveBeenCalled();
      jest.advanceTimersByTime(REPORT_MS);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith([expect.objectContaining({ name: 'Pedals', axes: [0], values: [1] })]);
      stop();
    });

    it('ends the reader once stopped, and reports nothing still on its way', async () => {
      const listener = jest.fn();
      const stop = watchInputs(listener);
      await print('D\t0\ta\tb\tPedals');
      stop();
      await print('V\t0\t0');
      jest.advanceTimersByTime(REPORT_MS);

      expect(kill).toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
    });

    it('reports nothing where the reader cannot run', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const listener = jest.fn();
      watchInputs(listener);
      const failed = once(reader, 'error').catch(() => undefined);
      reader.emit('error', new Error('ENOENT'));
      await failed;

      expect(console.warn).toHaveBeenCalled();
      expect(listener).not.toHaveBeenCalled();
    });
  });
});
