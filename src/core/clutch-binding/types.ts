/**
 * A clutch of ours put into controls.ini, and the one it took the place of.
 */
export interface ClutchSwap {
  /**
   * The [CLUTCH] keys as they were, by name, one left out as what that meant.
   */
  original: Record<string, string>;
  /**
   * The [CLUTCH] keys as written.
   */
  written: Record<string, string>;
}
