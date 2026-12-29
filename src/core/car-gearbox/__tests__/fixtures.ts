import { acdKey } from '../utils.ts';

/**
 * A number as a packed file holds it.
 * @param value The number
 * @returns Its four bytes
 */
const int = (value: number): Buffer => {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32LE(value);

  return bytes;
};

/**
 * Packs files the way a car's data.acd does.
 * @param folder The car's folder name, which it is packed with
 * @param files Each file's text, by name
 * @param marked Whether it opens with the header some do
 * @returns The packed file
 */
export const packed = (folder: string, files: Record<string, string>, marked = false): Buffer => {
  const key = acdKey(folder);

  return Buffer.concat([
    ...(marked ? [int(-1111), int(0)] : []),
    ...Object.entries(files).flatMap(([name, text]) => [
      int(name.length),
      Buffer.from(name, 'latin1'),
      int(text.length),
      ...[...Buffer.from(text, 'latin1')].map((byte, at) => int((byte + key.charCodeAt(at % key.length)) % 256)),
    ]),
  ]);
};
