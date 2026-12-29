/**
 * The file Assetto Corsa and Content Manager keep the player's controls in.
 */
export const CONTROLS_INI = 'controls.ini';

/**
 * Where Content Manager moves that file while a car runs a controls preset of
 * its own, before putting it back - so a clutch of ours may be in there instead.
 */
export const CONTROLS_BACKUP = 'controls.ini_backup_cm_carspec';

/**
 * The section naming the clutch.
 */
export const CLUTCH_SECTION = 'CLUTCH';

/**
 * The section listing the devices the others name by number.
 */
export const CONTROLLERS_SECTION = 'CONTROLLERS';

/**
 * The keys of a clutch, in the order Content Manager writes them.
 */
export const CLUTCH_KEYS = ['AXLE', 'GAMMA', 'JOY', 'MAX', 'MIN'] as const;

/**
 * What a key a file leaves out counts as. Stock presets have no GAMMA, and a
 * key of ours cannot be taken back out, only set to what its absence meant.
 */
export const CLUTCH_DEFAULTS: Readonly<Record<typeof CLUTCH_KEYS[number], string>> = {
  AXLE: '-1', GAMMA: '1', JOY: '-1', MAX: '1', MIN: '-1',
};
