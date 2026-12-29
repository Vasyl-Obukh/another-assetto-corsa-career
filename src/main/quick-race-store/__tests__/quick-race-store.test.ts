import {
  afterEach, beforeEach, describe, expect, it, jest,
} from '@jest/globals';
import { readdir, rename, writeFile } from 'node:fs/promises';

import { makeContent } from '../../../core/series/__tests__/fixtures.ts';
import { defaultWeatherOffer } from '../../../core/weather-forecast/index.ts';
import { AppError } from '../../../shared/errors/index.ts';
import type { LaunchRecord, RaceStatus, SessionDefinition } from '../../../shared/types/index.ts';
import { SHIPPED_CATALOGUE } from '../../../shared/utils/car-classes/index.ts';
import {
  fake, fakeContentStore, fakeRaceStore, fakeSettingsStore,
} from '../../__tests__/fakes/index.ts';
import type { FakeRaceStore } from '../../__tests__/fakes/index.ts';
import type { ClassStore } from '../../class-store/index.ts';
import type { SeriesStore } from '../../series-store/index.ts';
import { createQuickRaceStore } from '../quick-race-store.ts';
import type { QuickRaceStore } from '../quick-race-store.ts';

jest.mock('node:fs/promises');

const PRACTICE: SessionDefinition[] = [{ type: 'practice', minutes: 30 }];
const RACE: SessionDefinition[] = [{ type: 'race', laps: 3 }];

const IDLE: RaceStatus = {
  phase: 'idle', launchIndex: null, startedAt: null, scale: null, failure: null, left: false,
};

/**
 * A launch that has run.
 * @param day The day of May it landed on
 * @param order Who finished where, or null for a session nobody is placed in
 * @returns The record
 */
const record = (day: number, order: number[] | null = null): LaunchRecord => ({
  index: 0, completedAt: `2026-05-0${day}T12:00:00.000Z`, archive: `${day}.json`, gridOrder: [0, 1], classification: order,
});

describe('main/quick-race-store', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(readdir).mockResolvedValue([]);
    jest.mocked(writeFile).mockResolvedValue(undefined);
    jest.mocked(rename).mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  /**
   * Builds a store holding one race that can be driven.
   * @param sessions Its sessions
   * @returns The store, the race store under it, the race, and the ways to move it on
   */
  const build = async (sessions: SessionDefinition[]) => {
    const race: FakeRaceStore = fakeRaceStore();
    const store: QuickRaceStore = await createQuickRaceStore(
      'D:\\userData',
      fakeContentStore(makeContent()),
      fake<ClassStore>('classes', { catalogue: () => SHIPPED_CATALOGUE }),
      fake<SeriesStore>('series', { offer: async () => defaultWeatherOffer(makeContent()) }),
      fakeSettingsStore(),
      race,
    );
    const { race: made } = await store.create();
    const quick = {
      ...made,
      track: { id: 'magione' },
      car: { model: 'test_car' },
      playerClass: 'main',
      classes: [{
        id: 'main', name: 'Main', eligibility: { kind: 'cars' as const, cars: ['test_car'] }, cars: 2,
      }],
      sessions,
    };
    await store.save(quick);
    /**
     * Pushes what the race store says of the race's slot.
     * @param completed What has run of it
     * @param status What differs in its status
     */
    const push = async (completed: LaunchRecord[], status: Partial<RaceStatus> = {}): Promise<void> => {
      const { definition } = race.loaded[race.loaded.length - 1];
      const { plan } = await store.get(quick.id);
      race.push({
        ...await race.get(),
        definition,
        plan,
        state: { raceId: definition.id, launchCount: 1, completed },
        status: { ...IDLE, ...status },
      });
    };

    return {
      store, race, quick, push,
    };
  };

  describe('launch', () => {
    // Practice used to lock once driven, and ask to be started over every time.
    it('runs a finished practice again, taking the new result in place of the old', async () => {
      const { store, race, quick, push } = await build(PRACTICE);
      await store.launch(quick.id);
      await push([record(1)]);
      expect(await store.get(quick.id)).toMatchObject({ phase: 'setup', lastRaced: record(1).completedAt });

      await store.launch(quick.id);
      expect(race.loaded[1].completed).toEqual([]);
      await push([record(2)]);

      expect(await store.get(quick.id)).toMatchObject({ phase: 'setup', lastRaced: record(2).completedAt });
    });

    it('keeps the last practice when the next is closed early', async () => {
      const { store, quick, push } = await build(PRACTICE);
      await store.launch(quick.id);
      await push([record(1)]);
      await store.launch(quick.id);
      await push([], { phase: 'waiting', launchIndex: 0 });
      expect((await store.get(quick.id)).sessions.map((one) => one.status)).toEqual(['next']);
      await push([], { left: true });

      expect((await store.get(quick.id)).sessions.map((one) => one.record?.archive)).toEqual(['1.json']);
    });

    it('keeps the last practice when the next cannot be launched', async () => {
      const { store, race, quick, push } = await build(PRACTICE);
      await store.launch(quick.id);
      await push([record(1)]);
      jest.spyOn(race, 'launch').mockRejectedValue(new AppError('paths.unresolved'));

      await expect(store.launch(quick.id)).rejects.toMatchObject({ code: 'paths.unresolved' });
      expect((await store.get(quick.id)).lastRaced).toBe(record(1).completedAt);
    });
  });

  describe('clutch', () => {
    it('is what the next launch is asked for, and Auto until then', async () => {
      const { store, race, quick } = await build(RACE);
      await store.launch(quick.id);
      await store.clutch(quick.id, 'wheel');
      await store.launch(quick.id);

      expect(race.clutches).toEqual(['auto', 'wheel']);
    });

    it('is not written down as Auto', async () => {
      const { store, quick } = await build(RACE);
      await store.clutch(quick.id, 'pedals');

      expect((await store.clutch(quick.id, 'auto')).race).not.toHaveProperty('clutch');
    });

    // Guards a fix: the page saved the whole race instead, which dropped the
    // result of a practice already driven.
    it('keeps what has been driven', async () => {
      const { store, quick, push } = await build(PRACTICE);
      await store.launch(quick.id);
      await push([record(1)]);

      expect(await store.clutch(quick.id, 'pedals')).toMatchObject({
        race: { clutch: 'pedals' }, lastRaced: record(1).completedAt,
      });
    });
  });

  describe('save', () => {
    it('refuses a race that has run', async () => {
      const { store, quick, push } = await build(RACE);
      await store.launch(quick.id);
      await push([record(1, [1, 0])]);

      await expect(store.save(quick)).rejects.toMatchObject({ code: 'quick.started' });
    });

    it('changes a practice that has run, which leaves nothing of it in the slot', async () => {
      const { store, race, quick, push } = await build(PRACTICE);
      await store.launch(quick.id);
      await push([record(1)]);
      const saved = await store.save({ ...quick, sessions: RACE });

      expect(saved).toMatchObject({ phase: 'setup', lastRaced: null });
      expect(race.slot()).toBeNull();
    });

    // A score is kept by the launch it was made of: kept by how many had run,
    // the race was shown the practice's.
    it('scores a race made of a practice that had run as its own', async () => {
      const { store, quick, push } = await build(PRACTICE);
      await store.launch(quick.id);
      await push([record(1)]);
      const practised = await store.get(quick.id);
      await store.save({ ...quick, sessions: RACE });
      await store.launch(quick.id);
      await push([record(2, [1, 0])]);
      const raced = await store.get(quick.id);

      expect(raced.phase).toBe('finished');
      expect(raced.score).not.toBe(practised.score);
      expect(raced.score?.recordedAt).toBe(record(2).completedAt);
    });
  });
});
