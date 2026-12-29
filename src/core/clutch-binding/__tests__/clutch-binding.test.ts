import {
  beforeEach, describe, expect, it, jest,
} from '@jest/globals';
import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { CONTROLS, wheelClutch } from './fixtures.ts';
import { applyClutch, boundClutch, restoreClutch } from '../clutch-binding.ts';
import type { ClutchSwap } from '../types.ts';

jest.mock('node:fs/promises');

const CFG = 'D:\\docs\\cfg';
const FILE = path.join(CFG, 'controls.ini');
const BACKUP = path.join(CFG, 'controls.ini_backup_cm_carspec');

/**
 * An error carrying one of Node's codes.
 * @param code The errno code
 * @returns The error
 */
const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

describe('core/clutch-binding', () => {
  const disk = new Map<string, Buffer>();

  /**
   * What a file on the test's disk holds.
   * @param file The file
   * @returns Its text
   */
  const textOf = (file: string): string | undefined => disk.get(file)?.toString('utf8');

  beforeEach(() => {
    disk.clear();
    disk.set(FILE, Buffer.from(CONTROLS));
    jest.mocked(readFile).mockImplementation((async (file: unknown, encoding: BufferEncoding) => {
      const held = disk.get(String(file));
      if (!held) throw errno('ENOENT');

      return held.toString(encoding);
    }) as typeof readFile);
    jest.mocked(writeFile).mockImplementation((async (file: unknown, text: string, encoding: BufferEncoding) => {
      disk.set(String(file), Buffer.from(text, encoding));
    }) as typeof writeFile);
    jest.mocked(rename).mockImplementation(async (from, to) => {
      disk.set(String(to), disk.get(String(from)) as Buffer);
      disk.delete(String(from));
    });
  });

  /**
   * Swaps a clutch in and hands back what was kept of the player's.
   * @param clutch The clutch
   * @returns The swap
   */
  const swapIn = async (clutch = wheelClutch()): Promise<ClutchSwap> => {
    let kept: ClutchSwap | null = null;
    await applyClutch(CFG, clutch, async (swap) => { kept = swap; });
    if (!kept) throw new Error('Nothing was swapped');

    return kept;
  };

  describe('boundClutch', () => {
    it("reads the player's clutch", async () => {
      expect(await boundClutch(CFG, null)).toMatchObject({ device: 'Pedals', axle: 2 });
    });

    // Guards a fix: copied during a race, the wheel's tile got the clutch the
    // app had put there for the pedals.
    it('sees through a clutch of ours to theirs', async () => {
      const swap = await swapIn();

      expect(await boundClutch(CFG, swap)).toMatchObject({ device: 'Pedals', axle: 2, gamma: 1.4 });
    });

    it('answers what they have bound since, over the one we kept', async () => {
      const swap = await swapIn();
      disk.set(FILE, Buffer.from(CONTROLS.replace('AXLE=2', 'AXLE=6')));

      expect(await boundClutch(CFG, swap)).toMatchObject({ axle: 6 });
    });

    it('answers nothing without the file', async () => {
      disk.clear();

      expect(await boundClutch(CFG, null)).toBeNull();
    });
  });

  describe('applyClutch', () => {
    it("keeps the player's clutch before writing over it", async () => {
      await applyClutch(CFG, wheelClutch(), async () => { expect(textOf(FILE)).toBe(CONTROLS); });

      expect(textOf(FILE)).toContain('AXLE=5');
      expect.assertions(2);
    });

    it("leaves the player's clutch alone when it could not be kept", async () => {
      await expect(applyClutch(CFG, wheelClutch(), async () => { throw errno('ENOSPC'); })).rejects.toThrow('ENOSPC');
      expect(textOf(FILE)).toBe(CONTROLS);
    });

    // Guards a fix: written in place, a write cut short lost every control the
    // player had bound.
    it('never leaves the file half-written', async () => {
      jest.mocked(writeFile).mockImplementation((async (file: unknown) => {
        disk.set(String(file), Buffer.from('[HEA'));
        throw errno('ENOSPC');
      }) as typeof writeFile);

      await expect(applyClutch(CFG, wheelClutch(), async () => {})).rejects.toThrow('ENOSPC');
      expect(textOf(FILE)).toBe(CONTROLS);
    });

    it('says when that clutch was there already, and keeps nothing', async () => {
      await swapIn();
      const keep = jest.fn(async () => {});

      expect(await applyClutch(CFG, wheelClutch(), keep)).toBe(false);
      expect(keep).not.toHaveBeenCalled();
    });

    // Guards a fix: a name outside Latin went into the file as broken bytes.
    it('writes a device named in any script, and every other byte as it was', async () => {
      disk.set(FILE, Buffer.from(CONTROLS.replace('CON0=Wheel Base', 'CON0=Кермо')));
      await swapIn(wheelClutch({ instance: '{cccc}', product: '{cc00}', device: 'Педалі' }));

      expect(textOf(FILE)).toContain('CON0=Кермо');
      expect(textOf(FILE)).toContain('CON2=Педалі');
    });
  });

  describe('restoreClutch', () => {
    it("puts the player's own back", async () => {
      await restoreClutch(CFG, await swapIn());

      expect(textOf(FILE)).toBe(CONTROLS);
    });

    it('puts it back in the copy Content Manager keeps while a car has controls of its own', async () => {
      const swap = await swapIn();
      disk.set(BACKUP, disk.get(FILE) as Buffer);
      disk.set(FILE, Buffer.from('[CLUTCH]\r\nAXLE=0\r\nJOY=0\r\n'));
      await restoreClutch(CFG, swap);

      expect(textOf(BACKUP)).toBe(CONTROLS);
      expect(textOf(FILE)).toBe('[CLUTCH]\r\nAXLE=0\r\nJOY=0\r\n');
    });

    it('leaves a clutch bound since', async () => {
      const swap = await swapIn();
      const since = CONTROLS.replace('AXLE=2', 'AXLE=6');
      disk.set(FILE, Buffer.from(since));
      await restoreClutch(CFG, swap);

      expect(textOf(FILE)).toBe(since);
    });

    it('has nothing to do once the file is gone', async () => {
      const swap = await swapIn();
      disk.clear();

      await expect(restoreClutch(CFG, swap)).resolves.toBeUndefined();
    });

    // Guards a fix: a locked file read as nothing to put back, and the kept
    // clutch was then thrown away.
    it('says so when the file is there but cannot be read', async () => {
      const swap = await swapIn();
      jest.mocked(readFile).mockRejectedValue(errno('EBUSY'));

      await expect(restoreClutch(CFG, swap)).rejects.toThrow('EBUSY');
    });
  });
});
