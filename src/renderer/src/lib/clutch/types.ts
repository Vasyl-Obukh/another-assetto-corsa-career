import type { ClutchBinding } from '../../../../shared/types';

/**
 * How one axis has moved since a clutch was asked for.
 */
export interface AxisTrack {
  /**
   * Where it was to begin with.
   */
  from: number;
  /**
   * The furthest from there it has been.
   */
  peak: number;
}

/**
 * How every axis has moved, by device and axis number.
 */
export type AxisTracks = Readonly<Record<string, AxisTrack>>;

/**
 * What the axes come to so far.
 */
export interface Followed {
  /**
   * How each has moved.
   */
  tracks: AxisTracks;
  /**
   * How far the furthest from its start is now, from 0 to 1.
   */
  travel: number;
  /**
   * The clutch that was pressed and let go, or null until one has been.
   */
  bound: ClutchBinding | null;
}
