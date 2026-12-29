/**
 * How far an axis runs from end to end.
 */
export const FULL_TRAVEL = 2;

/**
 * How much of that it has to move to be a clutch being pressed.
 */
export const PRESSED = 0.5;

/**
 * How much of its way out may be left once let go.
 */
export const LET_GO = 0.25;

/**
 * How near the middle an axis nobody has touched yet reads: DirectInput says
 * the middle until a device first reports.
 */
export const UNREAD = 0.001;
