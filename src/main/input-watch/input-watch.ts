// The connected wheel and pedals, watched only while a page shows them.

import { watchInputs } from '../../core/input-devices/index.ts';
import type { InputDevice } from '../../shared/types/index.ts';

/**
 * Where the axes of the connected devices are, while anyone asks.
 */
export interface InputWatch {
  /**
   * Starts watching, afresh when it already was - which finds a device
   * switched on since.
   */
  start(): void;
  /**
   * Stops watching.
   */
  stop(): void;
  /**
   * Subscribes to the axes moving.
   * @param listener Called with every device whenever one does
   * @returns A function that removes the listener
   */
  onChange(listener: (devices: InputDevice[]) => void): () => void;
}

/**
 * Creates a watch over the connected devices, not yet running.
 * @returns The watch
 */
export const createInputWatch = (): InputWatch => {
  const listeners = new Set<(devices: InputDevice[]) => void>();
  let end: (() => void) | null = null;

  const stop = (): void => {
    end?.();
    end = null;
  };

  return {
    start() {
      stop();
      end = watchInputs((next) => {
        for (const listener of listeners) listener(next);
      });
    },
    stop,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
