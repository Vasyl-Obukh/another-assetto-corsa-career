/**
 * The folder a car's data is in when it ships unpacked, which Assetto Corsa
 * reads over the packed file.
 */
export const DATA_DIR = 'data';

/**
 * The file a car's data is packed into otherwise.
 */
export const DATA_FILE = 'data.acd';

/**
 * Which file of the data describes the gearbox.
 */
export const DRIVETRAIN_INI = 'drivetrain.ini';

/**
 * What a packed file may open with, before eight bytes of header.
 */
export const ACD_MARK = -1111;

/**
 * How many bytes that header is.
 */
export const ACD_HEADER = 8;
