import type { ClutchInput, InputDevice } from '../../../../shared/types';
import type { DisplayableError } from '@/lib/ipc';

/**
 * The player's clutches being bound.
 */
export interface ClutchInputsState {
  /**
   * Every connected device and where its axes are.
   */
  devices: readonly InputDevice[];
  /**
   * Which clutch is waiting to be pressed, or null for neither.
   */
  listening: ClutchInput | null;
  /**
   * Whether the axes have been read since, so that a press now tells one end of
   * it from the other.
   */
  ready: boolean;
  /**
   * How far the axis moving most is from where it was, from 0 to 1, while one
   * is waiting.
   */
  travel: number;
  /**
   * What went wrong, until it is dismissed.
   */
  error: DisplayableError | null;
  /**
   * Waits for a clutch to be pressed and let go, then binds it.
   * @param input Which clutch it is
   */
  bind: (input: ClutchInput) => void;
  /**
   * Stops waiting.
   */
  cancel: () => void;
  /**
   * Binds the clutch Content Manager has bound.
   * @param input Which clutch it is
   */
  copy: (input: ClutchInput) => void;
  /**
   * Forgets a clutch.
   * @param input Which one
   */
  clear: (input: ClutchInput) => void;
  /**
   * Forgets the last error.
   */
  dismissError: () => void;
}
