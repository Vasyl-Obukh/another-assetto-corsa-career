import {
  beforeEach, describe, expect, it, jest,
} from '@jest/globals';

import { watchInputs } from '../../../core/input-devices/index.ts';
import type { InputDevice } from '../../../shared/types/index.ts';
import { createInputWatch } from '../input-watch.ts';

jest.mock('../../../core/input-devices/index.ts');

const DEVICE: InputDevice = {
  instance: 'a', product: 'b', name: 'Pedals', axes: [0], values: [1],
};

describe('main/input-watch', () => {
  describe('createInputWatch', () => {
    let running = 0;

    beforeEach(() => {
      running = 0;
      jest.mocked(watchInputs).mockImplementation(() => {
        running += 1;

        return () => { running -= 1; };
      });
    });

    it('reads nothing until started', () => {
      createInputWatch();

      expect(running).toBe(0);
    });

    it('never has two readers at once, however often it is started', () => {
      const watch = createInputWatch();
      watch.start();
      watch.start();

      expect(running).toBe(1);
      expect(watchInputs).toHaveBeenCalledTimes(2);
      watch.stop();
      watch.stop();
      expect(running).toBe(0);
    });

    it('tells whoever listens, until they stop', () => {
      const watch = createInputWatch();
      const listener = jest.fn();
      const off = watch.onChange(listener);
      watch.start();
      const report = jest.mocked(watchInputs).mock.calls[0][0];
      report([DEVICE]);
      off();
      report([DEVICE]);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener).toHaveBeenCalledWith([DEVICE]);
    });
  });
});
