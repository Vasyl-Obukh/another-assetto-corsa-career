import { ACD_HEADER, ACD_MARK } from './constants.ts';

/**
 * Brings a number into a byte, the way a cast to one does.
 * @param value The number, negative or not
 * @returns It, from 0 to 255
 */
const toByte = (value: number): number => ((value % 256) + 256) % 256;

/**
 * The key a car's data is packed with, which is made of its folder's name - so
 * a renamed folder no longer opens.
 *
 * Eight running figures, each over its own stride of the name. Divisions round
 * toward zero, and only the two that never divide may be cut to a byte early.
 * @param folder The car's folder name
 * @returns The key
 */
export const acdKey = (folder: string): string => {
  const codes = [...folder.toLowerCase()].map((one) => one.charCodeAt(0));
  const { length } = codes;

  const sum = codes.reduce((total, code) => total + code, 0);
  let second = 0;
  for (let at = 0; at < length - 1; at += 2) second = toByte(second * codes[at] - codes[at + 1]);
  let third = 0;
  for (let at = 1; at < length - 3; at += 3) {
    third = Math.trunc((third * codes[at]) / (codes[at + 1] + 27)) - 27 - codes[at - 1];
  }
  const fourth = 0x1683 - (sum - (codes[0] ?? 0));
  let fifth = 0x42;
  for (let at = 1; at < length - 4; at += 4) fifth = toByte((codes[at] + 15) * fifth * (codes[at - 1] + 15) + 22);
  let sixth = 0x65;
  for (let at = 0; at < length - 2; at += 2) sixth -= codes[at];
  let seventh = 0xab;
  for (let at = 0; at < length - 2; at += 2) seventh %= codes[at];
  let eighth = 0xab;
  for (let at = 0; at < length - 1; at += 1) eighth = Math.trunc(eighth / codes[at]) + codes[at + 1];

  return [sum, second, third, fourth, fifth, sixth, seventh, eighth].map(toByte).join('-');
};

/**
 * Takes one file out of a car's packed data.
 *
 * Each is its name and its size, then a 32-bit number per character.
 * @param packed The whole packed file
 * @param folder The car's folder name, which it is packed with
 * @param name Which file to take
 * @returns Its text, or null when there is none or the file is cut short
 */
export const unpackFile = (packed: Buffer, folder: string, name: string): string | null => {
  const key = acdKey(folder);
  let at = packed.length >= ACD_HEADER && packed.readInt32LE(0) === ACD_MARK ? ACD_HEADER : 0;

  while (at + 4 <= packed.length) {
    const nameEnd = at + 4 + packed.readInt32LE(at);
    if (nameEnd < at + 4 || nameEnd + 4 > packed.length) return null;

    const start = nameEnd + 4;
    const size = packed.readInt32LE(nameEnd);
    const end = start + size * 4;
    if (size < 0 || end > packed.length) return null;

    if (packed.toString('latin1', at + 4, nameEnd).toLowerCase() === name) {
      const text = Buffer.alloc(size);
      for (let one = 0; one < size; one += 1) {
        text[one] = toByte(packed[start + one * 4] - key.charCodeAt(one % key.length));
      }

      return text.toString('latin1');
    }
    at = end;
  }

  return null;
};
