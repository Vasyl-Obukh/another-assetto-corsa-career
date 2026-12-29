import {
  afterEach, beforeEach, describe, expect, it, jest,
} from '@jest/globals';
import {
  readdir, readFile, rename, rm, writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import { CONTROLS, wheelClutch } from '../../../core/clutch-binding/__tests__/fixtures.ts';
import { launchUri } from '../../../core/launch/index.ts';
import { makeContent, makeRace } from '../../../core/race-ini/__tests__/fixtures.ts';
import { waitForResults } from '../../../core/results/index.ts';
import { purePlanFile } from '../../../core/weather-plan/index.ts';
import type {
  AcPaths, ClutchChoice, EventState, LaunchRecord, SessionDefinition,
} from '../../../shared/types/index.ts';
import { fakeContentStore, fakeSettingsStore } from '../../__tests__/fakes/index.ts';
import { createRaceStore } from '../race-store.ts';
import type { RaceStore } from '../race-store.ts';

jest.mock('node:fs/promises');
jest.mock('node:timers/promises', () => ({ setTimeout: jest.fn(async () => {}) }));
jest.mock('../../../core/launch/index.ts', () => ({
  ...jest.requireActual<object>('../../../core/launch/index.ts'), launchUri: jest.fn(async () => {}),
}));
jest.mock('../../../core/results/index.ts', () => ({
  ...jest.requireActual<object>('../../../core/results/index.ts'), waitForResults: jest.fn(),
}));

/**
 * The folder the store keeps its files in.
 */
const RACE = path.join('D:\\userData', 'race');

/**
 * The career every test's event belongs to.
 */
const OWNER = '00000000-0000-4000-8000-000000000001';

/**
 * A career's results folder.
 */
const CAREER_RESULTS = path.join('D:\\userData', 'careers', OWNER, 'results');

/**
 * An install, as probed.
 */
const PATHS: AcPaths = {
  contentManager: 'D:\\cm\\Content Manager.exe',
  acRoot: 'D:\\ac',
  documents: 'D:\\docs\\Assetto Corsa',
  content: 'D:\\ac\\content',
  cfg: 'D:\\docs\\Assetto Corsa\\cfg',
  out: 'D:\\docs\\Assetto Corsa\\out',
  raceOut: 'D:\\docs\\Assetto Corsa\\out\\race_out.json',
};

/**
 * A record of one launch that has run.
 * @param index Which launch of the event
 * @returns The record
 */
const record = (index: number): LaunchRecord => ({
  index, completedAt: `2027-01-02T1${index}:00:00.000Z`, archive: `launch-${index}.json`, gridOrder: [], classification: null,
});

/**
 * An error carrying one of Node's codes.
 * @param code The errno code
 * @returns The error
 */
const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

/**
 * Serves the store's own files, and the archives in each results folder.
 * @param slot The event progress on disk, and whose event it is
 * @param slot.state The progress, or absent for none
 * @param slot.owner Whose event it is
 * @param archives The archive names in each results folder
 */
const onDisk = (
  slot: { state?: EventState; owner?: string | null } = {},
  archives: Record<string, readonly string[]> = {},
): void => {
  jest.mocked(readFile).mockImplementation((async (file: unknown) => {
    const name = String(file);
    if (name === path.join(RACE, 'event.json') && slot.state) return JSON.stringify(slot.state);
    if (name === path.join(RACE, 'owner.json')) return JSON.stringify({ owner: slot.owner ?? null });
    if (Object.keys(archives).includes(path.dirname(name))) {
      return JSON.stringify({ raceId: 'test-cup/one', result: { sessions: [] } });
    }
    throw errno('ENOENT');
  }) as typeof readFile);
  jest.mocked(readdir).mockImplementation((async (dir: unknown) => [
    ...(archives[String(dir)] ?? []),
  ]) as typeof readdir);
};

/**
 * Two launches of the cup's first round run, the slot's event the career's.
 */
const PART_WAY: EventState = { raceId: 'test-cup/one', launchCount: 3, completed: [record(0), record(1)] };

describe('main/race-store', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(writeFile).mockResolvedValue(undefined);
    jest.mocked(rename).mockResolvedValue(undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    onDisk();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /**
   * Builds a store over the files on disk.
   * @returns The store
   */
  const build = async (): Promise<RaceStore> => createRaceStore('D:\\userData', fakeContentStore(), fakeSettingsStore());

  describe('slot', () => {
    it('reads the event the slot holds, whose it is and what of it has run, off disk', async () => {
      onDisk({ state: PART_WAY, owner: OWNER });
      const store = await build();

      expect(store.slot()).toEqual({ owner: OWNER, raceId: 'test-cup/one', completed: PART_WAY.completed });
    });

    it('answers a finished event too, which progress leaves out', async () => {
      const finished = { ...PART_WAY, launchCount: 2 };
      onDisk({ state: finished, owner: OWNER });
      const store = await build();

      expect(store.progress()).toBeNull();
      expect(store.slot()?.completed).toHaveLength(2);
    });

    it('answers nothing for a slot no launch has run in', async () => {
      onDisk({ state: { ...PART_WAY, completed: [] }, owner: OWNER });

      expect((await build()).slot()).toBeNull();
      onDisk();
      expect((await build()).slot()).toBeNull();
    });
  });

  describe('empty', () => {
    it("forgets the event's progress and writes that down", async () => {
      onDisk({ state: PART_WAY, owner: OWNER });
      const store = await build();
      store.empty();
      await jest.runAllTimersAsync();

      expect(store.slot()).toBeNull();
      const written = jest.mocked(writeFile).mock.calls.find(([file]) => String(file).endsWith('event.json.tmp'));
      expect(JSON.parse(String(written?.[1]))).toBeNull();
    });

    // Loading a save empties the slot, and that has to work with no install
    // located, where describing the slot fails.
    it('reads nothing of the install', async () => {
      onDisk({ state: PART_WAY, owner: OWNER });
      const content = fakeContentStore();
      const read = jest.spyOn(content, 'content');
      const store = await createRaceStore('D:\\userData', content, fakeSettingsStore());
      store.empty();

      expect(read).not.toHaveBeenCalled();
    });
  });

  describe('use', () => {
    it('takes out a weather plan a launch the app was closed during left installed', async () => {
      const store = await build();
      const left = purePlanFile(PATHS.acRoot);
      jest.mocked(readFile).mockImplementation((async (file: unknown) => {
        if (String(file) === left) return '{}';
        throw errno('ENOENT');
      }) as typeof readFile);

      store.use(PATHS);
      await jest.runAllTimersAsync();

      expect(rm).toHaveBeenCalledWith(left, { force: true });
    });

    it('leaves the planners alone when pointed at no install', async () => {
      const store = await build();

      store.use(null);
      await jest.runAllTimersAsync();

      expect(rm).not.toHaveBeenCalled();
    });
  });

  describe('launch', () => {
    /**
     * Runs an event's first launch and lands what AC wrote for it at once.
     * @param session The event's one session
     * @param type AC's type for it
     * @returns The store, the launch settled
     */
    const landed = async (session: SessionDefinition, type: number): Promise<RaceStore> => {
      jest.mocked(waitForResults).mockResolvedValue({
        track: 'test_track',
        number_of_sessions: 1,
        players: [{ name: 'Me', car: 'test_car', skin: '' }],
        sessions: [{
          event: 0, name: 'S', type, lapsCount: 0, duration: 30, laps: [], lapstotal: [0], bestLaps: [],
        }],
      });
      const store = await createRaceStore('D:\\userData', fakeContentStore(makeContent()), fakeSettingsStore());
      store.use(PATHS);
      await store.load({ ...makeRace(), sessions: [session] }, []);
      await store.launch();
      await jest.runAllTimersAsync();

      return store;
    };

    // Closing the game used to record the session, and a career saved over it.
    it('records nothing of a practice closed part-way, which is still the next to run', async () => {
      const store = await landed({ type: 'practice', minutes: 30 }, 1);

      expect((await store.get()).status).toMatchObject({ phase: 'idle', left: true, failure: null });
      expect(store.slot()).toBeNull();
    });

    // The result lands while the launch is still answering, which used to write
    // the progress from before it back over it.
    it('records a race however it was left', async () => {
      const store = await landed({ type: 'race', laps: 5 }, 3);

      expect((await store.get()).status).toMatchObject({ phase: 'idle', left: false, failure: null });
      expect(store.slot()?.completed).toHaveLength(1);
    });
  });

  describe('the clutch of a launch', () => {
    const CONTROLS_FILE = path.join(PATHS.cfg, 'controls.ini');
    const KEPT = path.join(RACE, 'clutch.json');
    const GEARBOX = path.join(PATHS.content, 'cars', 'test_car', 'data', 'drivetrain.ini');
    const PEDALS = wheelClutch({
      instance: '{BBBB}', product: '{BB00}', device: 'Pedals', axle: 7,
    });
    const disk = new Map<string, string>();
    // Files that answer as locked, for as long as they are listed.
    const locked = new Set<string>();
    let atLaunch: string | undefined;

    beforeEach(() => {
      disk.clear();
      locked.clear();
      disk.set(CONTROLS_FILE, CONTROLS);
      disk.set(GEARBOX, '[GEARBOX]\nSUPPORTS_SHIFTER=0\n');
      jest.mocked(readFile).mockImplementation((async (file: unknown) => {
        if (locked.has(String(file))) throw errno('EBUSY');
        const held = disk.get(String(file));
        if (held === undefined) throw errno('ENOENT');

        return held;
      }) as typeof readFile);
      jest.mocked(writeFile).mockImplementation(async (file, text) => {
        if (locked.has(String(file))) throw errno('EBUSY');
        disk.set(String(file), String(text));
      });
      jest.mocked(rename).mockImplementation(async (from, to) => {
        disk.set(String(to), disk.get(String(from)) ?? '');
        disk.delete(String(from));
      });
      jest.mocked(rm).mockImplementation(async (file) => { disk.delete(String(file)); });
      jest.mocked(launchUri).mockImplementation((async () => {
        atLaunch = disk.get(CONTROLS_FILE);
      }) as unknown as typeof launchUri);
      jest.mocked(waitForResults).mockImplementation(() => new Promise(() => {}));
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    /**
     * Builds a store with a race ready to launch.
     * @param wheel Whether the wheel's clutch is bound as the pedals' is
     * @returns The store
     */
    const ready = async (wheel = true): Promise<RaceStore> => {
      const store = await createRaceStore('D:\\userData', fakeContentStore(makeContent()), fakeSettingsStore({
        clutch: { pedals: PEDALS, wheel: wheel ? wheelClutch() : null },
      }));
      store.use(PATHS);
      await jest.runAllTimersAsync();
      await store.load({ ...makeRace(), sessions: [{ type: 'race', laps: 5 }] }, []);

      return store;
    };

    /**
     * Launches and calls the wait off again.
     * @param store The store
     * @param clutch What the race asks for
     * @returns The controls Content Manager was launched with
     */
    const raced = async (store: RaceStore, clutch?: ClutchChoice): Promise<string | undefined> => {
      await store.launch({ clutch });
      await store.cancel();

      return atLaunch;
    };

    it("binds the one the car needs, and puts the player's own back after", async () => {
      const store = await ready();

      expect(await raced(store)).toContain('AXLE=5');
      expect(disk.get(CONTROLS_FILE)).toBe(CONTROLS);
      expect(disk.has(KEPT)).toBe(false);

      disk.set(GEARBOX, '[GEARBOX]\nSUPPORTS_SHIFTER=1\n');
      expect(await raced(store, 'auto')).toContain('AXLE=7');
    });

    it('binds the one asked for whatever the car needs', async () => {
      expect(await raced(await ready(), 'pedals')).toContain('AXLE=7');
    });

    it("leaves the player's own for a car it cannot tell of, or with one bound alone", async () => {
      expect(await raced(await ready(false), 'pedals')).toBe(CONTROLS);

      disk.delete(GEARBOX);
      expect(await raced(await ready())).toBe(CONTROLS);
    });

    it("puts the player's own back at the next start, after closing during a race", async () => {
      await (await ready()).launch();
      expect(disk.get(CONTROLS_FILE)).toContain('AXLE=5');
      await ready();

      expect(disk.get(CONTROLS_FILE)).toBe(CONTROLS);
    });

    // Guards a fix: the swap went ahead with nothing kept to put back.
    it("launches with the player's own when it could not be kept", async () => {
      const store = await ready();
      locked.add(`${KEPT}.tmp`);

      expect(await raced(store)).toBe(CONTROLS);
    });

    // Guards two fixes: the kept clutch was thrown away when the file was
    // locked, or replaced by ours at the next launch.
    it("keeps the player's own through a failure to put it back", async () => {
      const store = await ready();
      await store.launch();
      locked.add(CONTROLS_FILE);
      await store.cancel();
      const kept = disk.get(KEPT);
      expect(kept).toContain('"AXLE": "2"');
      await raced(store, 'pedals');
      expect(disk.get(KEPT)).toBe(kept);

      locked.clear();
      await raced(store, 'pedals');
      expect(disk.get(CONTROLS_FILE)).toBe(CONTROLS);
    });

    it("answers the player's own as bound in Content Manager, ours in its place or not", async () => {
      const store = await ready();
      const own = await store.boundClutch();
      expect(own).toMatchObject({ device: 'Pedals', axle: 2 });
      await store.launch();

      expect(await store.boundClutch()).toEqual(own);
    });

    it('refuses to answer with none bound, or no install known', async () => {
      const store = await ready();
      disk.delete(CONTROLS_FILE);
      await expect(store.boundClutch()).rejects.toMatchObject({ code: 'clutch.notBound' });

      store.use(null);
      await expect(store.boundClutch()).rejects.toMatchObject({ code: 'paths.unresolved' });
    });
  });

  describe('reset', () => {
    it("forgets the event's progress, as empty does", async () => {
      onDisk({ state: PART_WAY, owner: OWNER });
      const store = await build();
      const setup = await store.reset();

      expect(setup.state).toBeNull();
      expect(store.slot()).toBeNull();
    });
  });

  describe('scope', () => {
    it("reads results out of the career's folder, newest first", async () => {
      onDisk({}, { [CAREER_RESULTS]: ['2027-01-02T10-00-00.json', '2027-01-03T10-00-00.json'] });
      const store = await build();
      store.scope(OWNER, CAREER_RESULTS);

      expect((await store.results()).map((one) => one.file)).toEqual(['2027-01-03T10-00-00.json', '2027-01-02T10-00-00.json']);
    });

    it('lists only the archives the scope names, asking once per read', async () => {
      onDisk({}, { [CAREER_RESULTS]: ['2027-01-02T10-00-00.json', '2027-01-03T10-00-00.json'] });
      const store = await build();
      const listed = jest.fn(() => new Set(['2027-01-02T10-00-00.json']));
      store.scope(OWNER, CAREER_RESULTS, listed);

      expect((await store.results()).map((one) => one.file)).toEqual(['2027-01-02T10-00-00.json']);
      expect(listed).toHaveBeenCalledTimes(1);
    });

    it('lists every archive when the scope answers null', async () => {
      onDisk({}, { [CAREER_RESULTS]: ['2027-01-02T10-00-00.json'] });
      const store = await build();
      store.scope(OWNER, CAREER_RESULTS, () => null);

      expect(await store.results()).toHaveLength(1);
    });

    it("goes back to the store's own folder, listing everything, with no career open", async () => {
      const own = path.join(RACE, 'results');
      onDisk({}, { [CAREER_RESULTS]: ['2027-01-02T10-00-00.json'], [own]: ['2027-01-05T10-00-00.json'] });
      const store = await build();
      store.scope(OWNER, CAREER_RESULTS, () => new Set());
      store.scope(null, null);

      expect((await store.results()).map((one) => one.file)).toEqual(['2027-01-05T10-00-00.json']);
    });

    it('owns the slot for the career it is scoped to, and no other', async () => {
      onDisk({ state: PART_WAY, owner: OWNER });
      const store = await build();

      expect(store.progress()).toBeNull();
      store.scope(OWNER, CAREER_RESULTS);
      expect(store.progress()).toEqual({ raceId: 'test-cup/one', completed: 2, inFlight: false });
    });
  });
});
