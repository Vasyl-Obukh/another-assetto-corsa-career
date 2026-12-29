import {
  afterEach, beforeEach, describe, expect, it, jest,
} from '@jest/globals';
import {
  access, copyFile, mkdir, readdir, readFile, rename, rm, unlink, writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import {
  CAREER_ID, FULL_GRID, makeAvailability, makeCar, makeCareer, makeChampionship, makeClassEntry, makeEntry, makeEvent,
  makeListing, makePlan, makeRound, makeSeason,
} from './fixtures.ts';
import { classOffers, rungPosition } from '../../../core/seat-offers/index.ts';
import { DEFAULT_CAREER_SETTINGS } from '../../../shared/constants/index.ts';
import {
  ContentSource, Discipline, SeasonLength, TeamBudget,
} from '../../../shared/types/index.ts';
import type {
  Car,
  Career,
  CareerSeason,
  CareerSettings,
  Championship,
  Contract,
  ContractTerms,
  DrivingAids,
  HistoricDraw,
  LaunchRecord,
  Mail,
  MissingTrack,
  NewCareerRequest,
  NewChampionshipRequest,
  RacePlace,
  RaceSetup,
  SeasonEntry,
  SeasonEvent,
  SeatOffer,
  SeriesListing,
  SeriesRequirements,
  Settings,
  SponsorDeal,
  SponsorOffer,
} from '../../../shared/types/index.ts';
import { addDays, weekdayOf } from '../../../shared/utils/calendar-days/index.ts';
import { dropRating, ratingFloor } from '../../../shared/utils/career-eligibility/index.ts';
import {
  noticeId, offerDay, offerId, seatId,
} from '../../../shared/utils/contracts/index.ts';
import { prizeTable } from '../../../shared/utils/prizes/index.ts';
import { sponsorNewsId, sponsorRenewalId } from '../../../shared/utils/sponsors/index.ts';
import { standaloneStanding } from '../../../shared/utils/standalone/index.ts';
import {
  fakeContentStore, fakeRaceStore, fakeSeriesStore, fakeSettingsStore, raceSetup,
} from '../../__tests__/fakes/index.ts';
import type { FakeRaceStore, FakeSeriesStore } from '../../__tests__/fakes/index.ts';
import { packZip, unpackZip } from '../../zip-archive/index.ts';
import { createCareerStore } from '../career-store.ts';
import type { CareerStore } from '../career-store.ts';
import {
  materialiseEvents, profileOf, seasonSalt, stateOf,
} from '../utils.ts';

jest.mock('node:fs/promises');

const readFileMock = jest.mocked(readFile);
const writeFileMock = jest.mocked(writeFile);

/**
 * The moment every test runs at: early in a season, so the whole year is ahead.
 */
const NOW = new Date('2027-01-01T09:00:00.000Z');

/**
 * Everything a test builds a store over.
 */
interface Harness {
  /**
   * The store under test.
   */
  store: CareerStore;
  /**
   * The championship library it reads.
   */
  series: FakeSeriesStore;
  /**
   * The historic event library it draws from.
   */
  historic: FakeSeriesStore;
  /**
   * The race store it runs events through.
   */
  race: FakeRaceStore;
}

/**
 * What a test wants the store built over.
 */
interface HarnessOptions {
  /**
   * The championships the library holds.
   */
  listings?: readonly SeriesListing[];
  /**
   * The historic events the pool holds.
   */
  historic?: readonly SeriesListing[];
  /**
   * Settings beyond the defaults.
   */
  settings?: Partial<Settings>;
  /**
   * The career's own settings beyond the defaults, for the career it starts
   * or opens. Historic events are off unless a test turns them on, so a season
   * holds only what the test entered.
   */
  careerSettings?: Partial<CareerSettings>;
  /**
   * A career already on disk, which the harness opens - or, absent, the one it
   * starts as New career would.
   */
  career?: Career;
  /**
   * Leaves every career closed, as the start screen does.
   */
  closed?: boolean;
  /**
   * The cars installed, which are the whole library.
   */
  cars?: readonly Car[];
  /**
   * What each installed car costs, by folder ID.
   */
  prices?: Readonly<Record<string, number>>;
  /**
   * Whether no install has been located, which is what a car's lookup refuses on.
   */
  noInstall?: boolean;
  /**
   * The cars a weekly sale may draw from, by folder ID - none unless given.
   */
  onSale?: readonly string[];
}

/**
 * The career a test starts when it has none on disk: the year the clock is in,
 * on the rung the cup's class sits.
 */
const NEW_CAREER: NewCareerRequest = {
  driver: { name: 'Test Driver', nation: 'GBR' },
  year: 2027,
  level: 4,
  money: 100_000,
  settings: { historicFrequency: 'off' },
};

/**
 * What New championship asks for: the cup's one class in its one car, raced in
 * a year of its own.
 */
const NEW_CHAMPIONSHIP: NewChampionshipRequest = {
  driver: { name: ' Oksana ', nation: 'UKR' },
  year: 2030,
  series: 'test-cup',
  entry: 'main',
  car: { model: 'test_car' },
};

/**
 * New career's request, with the career's own settings a test asks for.
 * @param settings The settings beyond the defaults
 * @returns The request
 */
const newCareer = (settings: Partial<CareerSettings>): NewCareerRequest => ({
  ...NEW_CAREER,
  settings: { ...NEW_CAREER.settings, ...settings },
});

/**
 * The championship most tests race: two rounds, one class at the bottom rung.
 */
const CUP = makeChampionship();

/**
 * The cup with its second round out of reach, its track not installed.
 */
const UNRACEABLE_TWO = makeListing(CUP, {
  availability: makeAvailability(CUP, {
    rounds: makeAvailability(CUP).rounds.map((one) => (one.round === 'two'
      ? { ...one, track: { key: 'track_two', id: 'track_two', layout: '' } as MissingTrack }
      : one)),
  }),
});

/**
 * What a championship racing the base game alone needs, which the draw asks
 * the content sources about.
 */
const BASE_ONLY: SeriesRequirements = {
  sources: [ContentSource.BASE],
  packs: [],
  makers: [],
  distributors: [],
  pools: [],
  rounds: { packs: [] },
  widenedBy: { packs: [], makers: [], distributors: [] },
};

/**
 * An error carrying one of Node's codes.
 * @param code The errno code
 * @returns The error
 */
const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

/**
 * Builds a career store over fakes.
 * @param options What it is built over
 * @returns The store and the fakes it was handed
 */
const harness = async (options: HarnessOptions = {}): Promise<Harness> => {
  const own = options.careerSettings ?? {};
  const career = options.career && { ...options.career, settings: { ...options.career.settings, ...own } };
  if (career) readFileMock.mockResolvedValue(JSON.stringify(career));

  const series = fakeSeriesStore(options.listings ?? [makeListing(CUP)]);
  const historic = fakeSeriesStore(options.historic ?? []);
  const race = fakeRaceStore();
  const content = fakeContentStore({ cars: [...options.cars ?? []] }, options.prices, options.onSale);
  if (options.noInstall) content.car = async () => { throw new Error('no install'); };
  const store = await createCareerStore(
    'D:\\userData',
    series,
    historic,
    race,
    content,
    fakeSettingsStore(options.settings),
  );
  if (career) await store.open(career.id);
  else if (!options.closed) await store.create(newCareer(own));

  return {
    store, series, historic, race,
  };
};

/**
 * A historic event of one round: one class, prize money and no points.
 * @param id Its id
 * @returns Its listing
 */
const historicListing = (id: string): SeriesListing => {
  const event = makeChampionship({
    id,
    name: `Historic ${id}`,
    rounds: [makeRound('only')],
    pointsSystems: [{ id: 'standard', name: 'None', positions: [] }],
  });

  return makeListing(event, { availability: makeAvailability(event, { requires: BASE_ONLY }) });
};

/**
 * A season holding a career on disk, with the clock standing where the test
 * puts it.
 * @param season The season
 * @param date Where the clock stands
 * @returns The career
 */
const careerWith = (season: Partial<CareerSeason>, date = '2027-01-01'): Career => makeCareer({
  startDate: '2027-01-01',
  date,
  seasons: [makeSeason({
    startDate: '2027-01-01', endDate: '2027-12-31', historicDrawn: true, ...season,
  })],
});

/**
 * The season entry a career holds for a championship.
 * @param career The career
 * @param series The championship's id
 * @returns The entry
 */
const entryOf = (career: Career | null, series = CUP.id) => {
  const entry = career?.seasons.at(-1)?.entries.find((one) => one.series === series);
  if (!entry) throw new Error(`no entry for ${series}`);

  return entry;
};

/**
 * The race id the historic event the inbox tests draw is raced under this
 * season.
 */
const H1_RACE = 'h1/only@0.0';

/**
 * The id of the mail inviting the player to that event.
 */
const H1_INVITE = `invite:${H1_RACE}`;

/**
 * A historic event the season drew: raced on 3 February, its class entering
 * at a fee of its own over the event's, and its invitations going out four
 * weeks before.
 * @param over Whatever the test wants said differently
 * @returns The draw
 */
const drawnHistoric = (over: Partial<HistoricDraw> = {}): HistoricDraw => ({
  series: 'h1',
  championship: {
    ...historicListing('h1').series,
    entryFee: 1_000,
    entries: [makeClassEntry({ entryFee: 2_500 })],
  },
  round: 'only',
  raceId: H1_RACE,
  date: '2027-02-03',
  invitations: '2027-01-06',
  ...over,
});

/**
 * The mail inviting the player to a drawn historic event, sent and unopened:
 * the class's first seat, in the class's car.
 * @param draw The historic event
 * @param over Whatever the test wants said differently
 * @returns The mail
 */
const invitationTo = (draw: HistoricDraw, over: Partial<Mail> = {}): Mail => ({
  id: `invite:${draw.raceId}`,
  kind: 'invitation',
  season: 0,
  arrived: draw.invitations,
  opened: false,
  deadline: draw.date,
  invitation: {
    series: draw.series, raceId: draw.raceId, entry: 'main', seat: 'seat-1', car: { model: 'test_car' },
  },
  ...over,
});

/**
 * A career on the top rung of road racing, which is certain of an invitation
 * to every road event, whose season drew one historic event.
 * @param draw The historic event
 * @param date Where the clock stands
 * @param inbox The mail it holds
 * @returns The career
 */
const topRung = (draw = drawnHistoric(), date = '2027-01-01', inbox: Mail[] = []): Career => {
  const career = careerWith({ historicEvents: [draw] }, date);

  return makeCareer({ ...career, level: { ...career.level, [Discipline.ROAD]: 1 }, inbox });
};

/**
 * A career holding an invitation to the drawn event still to be answered.
 * @param date Where the clock stands
 * @returns The career
 */
const invited = (date = '2027-01-10'): Career => {
  const draw = drawnHistoric({
    invitation: {
      on: '2027-01-06', outcome: 'invited', discipline: Discipline.ROAD, rung: 1, chance: 100,
    },
  });

  return topRung(draw, date, [invitationTo(draw)]);
};

/**
 * The historic event a career's current season drew.
 * @param career The career
 * @param series The historic event's id
 * @returns The draw, or undefined when the season drew no such event
 */
const drawOn = (career: Career | null, series = 'h1') => (
  career?.seasons.at(-1)?.historicEvents?.find((one) => one.series === series)
);

/**
 * One of a career's mail.
 * @param career The career
 * @param id The mail's id
 * @returns The mail, or undefined when the inbox holds no such mail
 */
const mailOf = (career: Career | null, id = H1_INVITE) => career?.inbox.find((one) => one.id === id);

/**
 * The cup's car, installed in two liveries.
 */
const TEST_CAR = makeCar('test_car');

/**
 * What the cup's car costs, which rents at 800 a round and repaints for 600.
 */
const PRICES = { test_car: 40_000 };

/**
 * A career holding the cup's car, bought a year before the clock in blue, with
 * a season entered in it as given.
 * @param entries The season's entries
 * @param money What the career holds
 * @returns The career
 */
const garaged = (entries: SeasonEntry[] = [], money = 100_000): Career => makeCareer({
  ...careerWith({ entries }),
  money,
  garage: [{
    model: 'test_car', skin: 'blue', paid: 40_000, listed: 40_000, bought: '2026-01-01',
  }],
});

/**
 * A record of one launch that has run.
 * @param index Which launch of the event
 * @returns The record
 */
const record = (index: number): LaunchRecord => ({
  index, completedAt: '2027-01-02T10:00:00.000Z', archive: `launch-${index}.json`, gridOrder: [], classification: null,
});

/**
 * A main sponsor's deal of oil, signed a month before the clock for a year.
 * @param over Whatever the test wants said differently
 * @returns The deal
 */
const sponsorDeal = (over: Partial<SponsorDeal> = {}): SponsorDeal => ({
  id: 'sponsor:test-cup/zero@0.0',
  sponsor: { name: 'Halden Lubricants', trade: 'oil', nation: 'GBR' },
  slot: 'main',
  covers: null,
  perks: [{ kind: 'racePay', amount: 500 }],
  target: { kind: 'start' },
  goal: { kind: 'racesStarted', count: 1 },
  rung: 4,
  signed: '2026-12-01',
  until: '2027-12-01',
  ...over,
});

/**
 * A round of the cup the player drove, finishing second.
 * @param date The ISO date it ran
 * @returns The round
 */
const drivenRound = (date: string): SeasonEvent => makeEvent('one', date, {
  status: 'raced',
  score: {
    round: 'one',
    recordedAt: `${date}T18:00:00.000Z`,
    races: [{
      launch: 2,
      session: null,
      name: 'Race',
      pointsSystem: 'standard',
      places: [{
        seat: 'seat-2',
        entry: 'main',
        team: null,
        driver: 'Test Driver',
        position: 2,
        classPosition: 2,
        qualifyingPosition: null,
        fastestLap: false,
        finishPoints: 18,
        fastestLapPoints: 0,
        qualifyingPoints: 0,
        points: 18,
      }],
    }],
  },
});

/**
 * A main sponsor's deal bringing a car and a bonus for one race started.
 */
const REWARD_DEAL = sponsorDeal({
  perks: [{
    kind: 'carReward',
    car: {
      model: 'test_car', name: 'Car test_car', price: 40_000, skin: 'red',
    },
  }, { kind: 'goalBonus', amount: 5_000 }],
});

/**
 * The id of the sponsor's offer the inbox tests answer.
 */
const SPONSOR_MAIL = 'sponsor:test-cup/one@0.0';

/**
 * A sponsor's offer to be the main sponsor, paying 2,000 on signing, as its
 * mail - open until 20 January unless the test says otherwise.
 * @param over Whatever the test wants said differently
 * @returns The mail
 */
const sponsorMail = (over: Partial<Mail> = {}): Mail => {
  const offer: SponsorOffer = {
    sponsor: { name: 'Vantor Tyres', trade: 'tyres', nation: 'DEU' },
    slot: 'main',
    covers: null,
    perks: [{ kind: 'racePay', amount: 500 }, { kind: 'signing', amount: 2000 }],
    target: { kind: 'start' },
    goal: { kind: 'racesStarted', count: 1 },
    rung: 4,
  };

  return {
    id: SPONSOR_MAIL, kind: 'sponsor', season: 0, arrived: '2026-12-21', opened: false, deadline: '2027-01-20', sponsor: offer, ...over,
  };
};

/**
 * What was last written to one of a career's files, as the disk would hold it.
 * @param name The file's name - career.json or state.json
 * @returns What it holds, or undefined when nothing was written to it
 */
const lastWritten = (name: string): unknown => {
  const call = writeFileMock.mock.calls.filter(([file]) => String(file).endsWith(`${name}.tmp`)).at(-1);

  return call ? JSON.parse(String(call[1])) : undefined;
};

/**
 * A second career's id, for the tests that hold more than one.
 */
const OTHER_ID = '00000000-0000-4000-8000-000000000002';

/**
 * Serves career files off a fake disk, one per career folder.
 * @param careers The careers on disk, each written under its own folder
 * @param names The folders readdir lists, the careers' own by default
 */
const onDisk = (careers: readonly Career[], names: readonly string[] = careers.map((one) => one.id)): void => {
  jest.mocked(readdir).mockResolvedValue(names as never);
  readFileMock.mockImplementation((async (file: unknown) => {
    const held = careers.find((one) => String(file).includes(one.id));
    if (!held) throw errno('ENOENT');

    return JSON.stringify(held);
  }) as typeof readFile);
};

/**
 * Lets queued work run, as a push from the race store is handled after it
 * returns.
 * @returns Resolves on a later turn of the event loop
 */
const settled = (): Promise<void> => new Promise((resolve) => { setImmediate(resolve); });

/**
 * The folder a career is kept in, as the store names it.
 * @param id The career's id
 * @returns The folder
 */
const folderOf = (id = CAREER_ID): string => path.join('D:\\userData', 'careers', id);

/**
 * The folder a standalone championship is kept in, as the store names it.
 * @param id Its id
 * @returns The folder
 */
const standaloneFolderOf = (id: string): string => path.join('D:\\userData', 'championships', id);

/**
 * Puts a standalone championship's two files on a disk held in memory.
 * @param files The disk
 * @param career The standalone championship
 * @param profile What its career.json holds, its own profile by default
 */
const putStandalone = (files: Map<string, string>, career: Career, profile: object = profileOf(career)): void => {
  files.set(path.join(standaloneFolderOf(career.id), 'career.json'), JSON.stringify(profile));
  files.set(path.join(standaloneFolderOf(career.id), 'state.json'), JSON.stringify(stateOf(career)));
};

/**
 * The file one of a career's saves is kept in.
 * @param id The save's id
 * @returns The file
 */
const saveFile = (id: string): string => path.join(folderOf(), 'saves', `${id}.json`);

/**
 * A named save's id.
 */
const NAMED_ID = '00000000-0000-4000-8000-0000000000aa';

/**
 * Holds files in memory for the commands that read back what they wrote:
 * every write lands in it, and reads, listings and deletes are served from it.
 * @param careers The careers on disk to start with, each as its two files
 * @returns The files, by path
 */
const memoryDisk = (careers: readonly Career[] = []): Map<string, string> => {
  const files = new Map<string, string>();
  for (const career of careers) {
    files.set(path.join(folderOf(career.id), 'career.json'), JSON.stringify(profileOf(career)));
    files.set(path.join(folderOf(career.id), 'state.json'), JSON.stringify(stateOf(career)));
  }
  writeFileMock.mockImplementation((async (file: unknown, data: unknown) => {
    files.set(String(file), String(data));
  }) as typeof writeFile);
  jest.mocked(rename).mockImplementation(async (from: unknown, to: unknown) => {
    const held = files.get(String(from));
    if (held === undefined) throw errno('ENOENT');
    files.delete(String(from));
    files.set(String(to), held);
  });
  readFileMock.mockImplementation((async (file: unknown) => {
    const held = files.get(String(file));
    if (held === undefined) throw errno('ENOENT');

    return held;
  }) as typeof readFile);
  // Each file or folder directly inside, so the careers folder lists careers.
  jest.mocked(readdir).mockImplementation((async (dir: unknown) => [...new Set([...files.keys()]
    .filter((file) => file.startsWith(`${String(dir)}${path.sep}`))
    .map((file) => file.slice(String(dir).length + 1).split(path.sep)[0]))]) as typeof readdir);
  jest.mocked(rm).mockImplementation(async (file: unknown) => {
    if (!files.delete(String(file))) throw errno('ENOENT');
  });

  return files;
};

/**
 * Puts a save of a career's state on the disk, as a save taken earlier would
 * have left it.
 * @param files The disk
 * @param id The save's id
 * @param career The career as the save holds it
 */
const putSave = (files: Map<string, string>, id: string, career: Career): void => {
  files.set(saveFile(id), JSON.stringify({
    version: 1,
    id,
    kind: id === 'quicksave' ? 'quick' : 'named',
    name: id === 'quicksave' ? null : 'Earlier',
    savedAt: '2026-12-31T10:00:00.000Z',
    date: career.date,
    moment: null,
    state: stateOf(career),
  }));
};

/**
 * Holds a career's folder in memory the way a backup and a restore use it:
 * `memoryDisk`'s files, plus the zips written beside them as bytes, and
 * folders renamed, removed and checked for whole.
 * @param careers The careers on disk to start with, each as its two files
 * @returns The files, by path, and the zips, by path
 */
const folderDisk = (careers: readonly Career[] = []): { files: Map<string, string>; zips: Map<string, Buffer> } => {
  const files = memoryDisk(careers);
  const zips = new Map<string, Buffer>();
  const inside = (folder: string): string[] => [...files.keys()]
    .filter((file) => file === folder || file.startsWith(`${folder}${path.sep}`));

  writeFileMock.mockImplementation((async (file: unknown, data: unknown) => {
    if (String(file).endsWith('.zip')) zips.set(String(file), data as Buffer);
    else files.set(String(file), Buffer.isBuffer(data) ? data.toString() : String(data));
  }) as typeof writeFile);
  // Bytes when asked for no encoding, as a backup reads its files.
  readFileMock.mockImplementation((async (file: unknown, encoding?: unknown) => {
    const zip = zips.get(String(file));
    if (zip) return zip;
    const held = files.get(String(file));
    if (held === undefined) throw errno('ENOENT');

    return encoding ? held : Buffer.from(held);
  }) as typeof readFile);
  jest.mocked(rename).mockImplementation(async (from: unknown, to: unknown) => {
    const moved = inside(String(from));
    if (moved.length === 0) throw errno('ENOENT');
    for (const file of moved) {
      const held = files.get(file) ?? '';
      files.delete(file);
      files.set(`${String(to)}${file.slice(String(from).length)}`, held);
    }
  });
  jest.mocked(rm).mockImplementation(async (target: unknown, options?: unknown) => {
    const gone = inside(String(target));
    if (gone.length === 0 && !(options as { force?: boolean } | undefined)?.force) throw errno('ENOENT');
    for (const file of gone) files.delete(file);
  });
  jest.mocked(access).mockImplementation(async (target: unknown) => {
    if (inside(String(target)).length === 0) throw errno('ENOENT');
  });

  return { files, zips };
};

/**
 * A career's backup, as Back up writes one.
 * @param career The career it holds
 * @param over Files to add, or to put in place of the career's own, by path
 * @returns The zip
 */
const backupOf = (career: Career, over: Record<string, string> = {}): Promise<Buffer> => {
  const held: Record<string, string> = {
    'backup.json': JSON.stringify({ version: 1, kind: 'career', backedUpAt: '2027-06-14T21:40:00.000Z' }),
    'career.json': JSON.stringify(profileOf(career)),
    'state.json': JSON.stringify(stateOf(career)),
    'results/2027-03-07T10-00-00.json': '{}',
    ...over,
  };

  return packZip(Object.entries(held).map(([name, data]) => ({ name, data: Buffer.from(data) })));
};

/**
 * Where a backup a test restores is kept.
 */
const BACKUP_FILE = 'D:\\backups\\career.zip';

/**
 * The cup with a team of each budget fielding two seats in its class, at a fee
 * a round.
 */
const TEAMED = makeChampionship({
  teams: [
    { id: 'works', name: 'Works Racing', budget: TeamBudget.WORKS },
    { id: 'indie', name: 'Indie Racing', budget: TeamBudget.INDEPENDENT },
    { id: 'priv', name: 'Privateer Racing', budget: TeamBudget.PRIVATEER },
  ],
  entries: [makeClassEntry({
    entryFee: 1_000,
    seats: ['works', 'indie', 'priv'].flatMap((team) => [{ id: `${team}-1`, team }, { id: `${team}-2`, team }]),
  })],
});

/**
 * The id of the mail holding the cup's offers for this season's one edition.
 */
const OFFER_MAIL = offerId(CUP.id, 0, 0);

/**
 * What the independent team of the cup offers: its slower seat, free, every
 * fee covered and half of every purse.
 */
const INDIE_TERMS: ContractTerms = {
  team: 'indie',
  teamName: 'Indie Racing',
  budget: TeamBudget.INDEPENDENT,
  entry: 'main',
  seat: 'indie-2',
  car: { model: 'test_car' },
  pay: 'free',
  amount: 0,
  feeCover: 1,
  prizeShare: 50,
};

/**
 * One team's offer for the cup's edition.
 * @param over Whatever the test wants said differently
 * @returns The offer
 */
const seatOffer = (over: Partial<SeatOffer> = {}): SeatOffer => ({
  ...INDIE_TERMS,
  series: CUP.id,
  seriesName: CUP.name,
  season: 0,
  edition: 0,
  opener: '2027-03-07',
  rounds: 2,
  editions: 1,
  entryName: 'Main',
  ladder: { discipline: Discipline.ROAD, tier: 4 },
  fees: 2_000,
  rent: 0,
  ...over,
});

/**
 * The privateer's offer: its slower seat, sold for the season.
 */
const PAID_SEAT = seatOffer({
  team: 'priv', teamName: 'Privateer Racing', budget: TeamBudget.PRIVATEER, seat: 'priv-2', pay: 'seat', amount: 3_000, prizeShare: 100,
});

/**
 * A career holding the cup's offers for its edition, still to be answered and
 * the edition's draw done.
 * @param offers The offers the mail holds
 * @param money What the career holds
 * @param mail Whatever the test wants said differently of the mail
 * @returns The career
 */
const offered = (offers: SeatOffer[], money = 100_000, mail: Partial<Mail> = {}): Career => makeCareer({
  ...careerWith({ offersDrawn: [`${CUP.id}:0`] }, '2027-01-05'),
  money,
  inbox: [{
    id: OFFER_MAIL,
    kind: 'offer',
    season: 0,
    arrived: '2027-01-01',
    opened: false,
    deadline: '2027-01-15',
    offers,
    ...mail,
  }],
});

/**
 * A career racing the cup under a contract with its independent team, the
 * first of three rounds raced and the other two at a fee each still to come.
 * @param contract Whatever the test wants said differently of the contract
 * @param money What the career holds
 * @returns The career
 */
const contracted = (contract: Partial<Contract> = {}, money = 100_000): Career => makeCareer({
  ...careerWith({
    offersDrawn: [`${CUP.id}:0`],
    entries: [makeEntry({
      championship: TEAMED,
      playerSeat: 'indie-2',
      contract: {
        ...INDIE_TERMS, offer: OFFER_MAIL, signed: '2027-01-01', ...contract,
      },
      events: [
        makeEvent('one', '2027-01-03', { status: 'raced', entryFee: 1_000 }),
        makeEvent('two', '2027-03-07', { entryFee: 1_000 }),
        makeEvent('three', '2027-06-06', { entryFee: 1_000 }),
      ],
    })],
  }, '2027-01-05'),
  money,
});

/**
 * The teamed cup under the first id whose seeded draw, for a career's first
 * season, sends two offers or more on a day after the season opens. Which id
 * that is belongs to the seeds, so it is searched for rather than written down.
 * @param career The career the draw is for
 * @returns The championship, the teams that offer and the day the offers go out
 */
const drawingCup = (career: Career): { championship: Championship; teams: string[]; day: string } => {
  const season = career.seasons[0];
  for (let at = 0; at < 200; at += 1) {
    const championship = { ...TEAMED, id: `offer-cup-${at}` };
    const entry = championship.entries[0];
    const events = materialiseEvents(championship, season, 0, season.startDate, entry.id);
    const day = offerDay(events[0].date);
    const offers = classOffers({
      championship,
      entry,
      salt: seasonSalt(career, season.index, 0),
      cars: ['test_car'],
      standing: 'rung',
      position: rungPosition(career.rating[Discipline.ROAD], entry.ladder.tier),
      experienced: false,
      fees: events.map((event) => event.entryFee ?? 0),
      winnerPrize: prizeTable(championship, entry.id, 'positions')[0] ?? 0,
      prizeSpeed: career.settings.prizeSpeed,
    });
    if (offers.length >= 2 && day > season.startDate) {
      return { championship, teams: offers.map((one) => one.team), day };
    }
  }
  throw new Error('no championship id draws two offers');
};

describe('main/career-store', () => {
  let open: CareerStore | null = null;

  beforeEach(() => {
    // The clock alone is faked: the store's own write debounce and the event
    // loop run as they do in the app.
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
        'nextTick', 'queueMicrotask', 'hrtime', 'performance',
      ],
    });
    readFileMock.mockRejectedValue(errno('ENOENT'));
    jest.mocked(readdir).mockResolvedValue([]);
    writeFileMock.mockResolvedValue(undefined);
    jest.mocked(rename).mockResolvedValue(undefined);
    jest.mocked(copyFile).mockResolvedValue(undefined);
    jest.mocked(unlink).mockResolvedValue(undefined);
    // Set again each time, since a test serving files from memory replaces them.
    jest.mocked(rm).mockResolvedValue(undefined);
    jest.mocked(access).mockResolvedValue(undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(async () => {
    // A pending debounced write would otherwise outlive the test.
    await open?.flush();
    open = null;
    jest.useRealTimers();
  });

  /**
   * Builds a store and remembers it, so the test's pending write is flushed.
   * @param options What it is built over
   * @returns The store and its fakes
   */
  const build = async (options: HarnessOptions = {}): Promise<Harness> => {
    const built = await harness(options);
    open = built.store;

    return built;
  };

  describe('createCareerStore', () => {
    it('has no career open until one is opened', async () => {
      const { store } = await build({ closed: true });

      expect(store.get()).toBeNull();
    });

    it('opens the career on disk as it was written', async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-03-07')] })] });
      const { store } = await build({ career });

      expect(store.get()?.id).toBe(career.id);
      expect(entryOf(store.get()).events[0].date).toBe('2027-03-07');
    });

    it('sets a career file that is not JSON aside rather than opening it', async () => {
      readFileMock.mockResolvedValue('{ not json');
      const { store } = await build({ closed: true });

      await expect(store.open(CAREER_ID)).rejects.toMatchObject({ code: 'career.unreadable' });
      expect(copyFile).toHaveBeenCalledWith(
        expect.stringContaining('career.json'),
        expect.stringContaining('career.corrupt-1.json'),
        expect.any(Number),
      );
      expect(store.get()).toBeNull();
    });

    it('races the rounds the clock passed without the player as soon as it opens', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07', { status: 'missed' })] })],
      }, '2027-04-01');
      const { store } = await build({ career });

      expect(entryOf(store.get()).events[0].simulated).toBe(true);
    });
  });

  describe('list', () => {
    it('lists every career on disk, played most recently first', async () => {
      onDisk([
        makeCareer({ playedAt: '2026-12-01T10:00:00.000Z', driver: { name: 'Older', nation: null } }),
        makeCareer({ id: OTHER_ID, playedAt: '2026-12-20T10:00:00.000Z', driver: { name: 'Newer', nation: 'UKR' } }),
      ]);
      const { store } = await build({ closed: true });

      expect((await store.list('career')).map((one) => one.driver?.name)).toEqual(['Newer', 'Older']);
    });

    it('passes over a folder that is not named by a career id', async () => {
      onDisk([makeCareer()], [CAREER_ID, 'notes', '..']);
      const { store } = await build({ closed: true });

      expect((await store.list('career')).map((one) => one.id)).toEqual([CAREER_ID]);
    });

    it('lists only the careers of the kind asked for', async () => {
      const { store } = await build({ closed: true });
      const files = memoryDisk([makeCareer()]);
      putStandalone(files, makeCareer({ id: OTHER_ID, kind: 'championship' }));

      expect((await store.list('career')).map((one) => one.id)).toEqual([CAREER_ID]);
      expect((await store.list('championship')).map((one) => one.id)).toEqual([OTHER_ID]);
    });

    // A career left out of the list could never be deleted from the app.
    it('lists a career it cannot read, or whose file names another career, as unreadable', async () => {
      onDisk([makeCareer({ id: OTHER_ID })], [CAREER_ID, OTHER_ID]);
      readFileMock.mockImplementation((async (file: unknown) => {
        if (String(file).includes(CAREER_ID)) return '{ not json';

        return JSON.stringify(makeCareer({ id: CAREER_ID }));
      }) as typeof readFile);
      const { store } = await build({ closed: true });

      expect(await store.list('career')).toEqual([
        {
          id: CAREER_ID, unreadable: true, driver: null, playedAt: null,
        },
        {
          id: OTHER_ID, unreadable: true, driver: null, playedAt: null,
        },
      ]);
    });

    it('lists a career whose state.json does not read as its newest save holds it', async () => {
      const career = careerWith({}, '2027-03-01');
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      files.set(path.join(folderOf(), 'state.json'), '{ not json');
      putSave(files, 'autosave-1', { ...career, date: '2027-02-01' });

      expect(await store.list('career')).toEqual([expect.objectContaining({ id: CAREER_ID, date: '2027-02-01' })]);
    });

    it('lists a career with nothing of its state to read as unreadable, naming its driver', async () => {
      const career = careerWith({});
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      files.delete(path.join(folderOf(), 'state.json'));

      expect(await store.list('career')).toEqual([{
        id: CAREER_ID, unreadable: true, driver: career.driver, playedAt: career.playedAt,
      }]);
    });

    it('lists an unreadable career with nothing to date it after every other', async () => {
      const career = makeCareer({ id: OTHER_ID, playedAt: '2020-01-01T00:00:00.000Z' });
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      files.set(path.join(folderOf(), 'career.json'), '{ not json');

      expect((await store.list('career')).map((one) => one.id)).toEqual([OTHER_ID, CAREER_ID]);
    });

    it('lists the career just started before it has been written', async () => {
      const { store } = await build();

      expect((await store.list('career')).map((one) => one.id)).toEqual([store.get()?.id]);
    });

    it('answers for the open career from memory, which is ahead of its file', async () => {
      const career = careerWith({});
      const { store } = await build({ career });
      await store.setDriver({ name: 'Renamed', nation: null });

      expect((await store.list('career'))[0].driver?.name).toBe('Renamed');
    });
  });

  describe('create', () => {
    it('opens on a sale for the week it starts in, drawn from the library', async () => {
      const { store } = await build({ closed: true, onSale: ['one_car', 'two_car'] });
      await store.create(NEW_CAREER);
      const sale = store.get()?.sale;

      expect(sale?.week).toBe('2026-12-28');
      expect([sale?.headline?.model, ...sale?.deals.map((deal) => deal.model) ?? []].sort()).toEqual(['one_car', 'two_car']);
    });

    it('takes an autosave as its first season opens, so it always has a save to carry on from', async () => {
      const { store } = await build({ closed: true });
      const files = memoryDisk();
      await store.create({ ...NEW_CAREER, year: 2030 });
      const id = store.get()?.id ?? '';
      const autosave = files.get(path.join(folderOf(id), 'saves', 'autosave-1.json'));

      expect(JSON.parse(autosave ?? '{}')).toMatchObject({
        kind: 'auto', date: '2030-01-01', moment: { kind: 'season', year: 2030 },
      });
    });

    it('opens a career racing the driver, year, rung and money asked for', async () => {
      const { store } = await build({ closed: true });
      await store.create({
        driver: { name: ' Oksana ', nation: 'UKR' }, year: 2030, level: 3, money: 250_000,
      });

      expect(store.get()).toMatchObject({
        driver: { name: 'Oksana', nation: 'UKR' },
        startDate: '2030-01-01',
        date: '2030-01-01',
        money: 250_000,
        level: { road: 3, touring: 3 },
        rating: { road: 3500, sportscar: 3500 },
        globalRating: 3500,
        playedAt: NOW.toISOString(),
      });
    });

    it("sends the season's seats for sale on the player's rungs, and news starts the day it opens", async () => {
      const { store } = await build({ closed: true, listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
      await store.create({ ...NEW_CAREER, year: 2030, level: 4 });
      const market = store.get()?.inbox.find((mail) => mail.kind === 'market');

      expect(store.get()?.newsFrom).toBe('2030-01-01');
      expect(market).toMatchObject({
        id: 'market:0', arrived: '2030-01-01', from: { role: 'paddock' },
      });
      expect(market?.market?.seats.map((seat) => [seat.team, seat.budget])).toEqual([['priv', TeamBudget.PRIVATEER]]);
      expect(store.get()?.seasons[0].marketDrawn).toBe(true);
    });

    it('sends no market news with no seat for sale on the rungs open', async () => {
      const { store } = await build({ closed: true, listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
      await store.create({ ...NEW_CAREER, year: 2030, level: 2 });

      expect(store.get()?.inbox.filter((mail) => mail.kind === 'market')).toEqual([]);
      expect(store.get()?.seasons[0].marketDrawn).toBe(true);
    });

    it('opens its ledger on the money it starts with, at the speed asked for', async () => {
      const { store } = await build({ closed: true });
      await store.create({ ...NEW_CAREER, year: 2030, settings: { prizeSpeed: 2 } });

      expect(store.get()?.ledger).toEqual([{
        key: 'opening', kind: 'opening', date: '2030-01-01', season: 0, amount: 100_000,
      }]);
      expect(store.get()?.settings.prizeSpeed).toBe(2);
    });

    it('opens its rating on the floor of the rung asked for, at the speed asked for', async () => {
      const { store } = await build({ closed: true });
      await store.create({
        ...NEW_CAREER, year: 2030, level: 3, settings: { ratingSpeed: 2 },
      });

      expect(store.get()?.globalRating).toBe(ratingFloor(3));
      expect(store.get()?.ratingLog).toEqual([{
        key: 'opening',
        kind: 'opening',
        date: '2030-01-01',
        season: 0,
        change: 0,
        globalChange: 0,
        global: ratingFloor(3),
        tier: 3,
      }]);
      expect(store.get()?.settings.ratingSpeed).toBe(2);
    });

    it('writes it into a folder of its own', async () => {
      const { store } = await build();
      await store.flush();

      expect(rename).toHaveBeenCalledWith(
        expect.stringContaining('career.json.tmp'),
        expect.stringMatching(new RegExp(`careers[\\\\/]${store.get()?.id}[\\\\/]career\\.json$`)),
      );
    });

    // The draw used to run after the career was already open, so a failed one
    // left an unwritten career open in main.
    it('leaves nothing open when the season\'s first invitations cannot be sent', async () => {
      const { store, historic } = await build({
        closed: true,
        historic: [historicListing('h1')],
        careerSettings: { historicFrequency: 'weekly' },
      });
      historic.validate = async () => { throw new Error('no install'); };

      await expect(store.create(newCareer({ historicFrequency: 'weekly' }))).rejects.toThrow('no install');
      expect(store.get()).toBeNull();
    });

    it('refuses a request no career can start from, leaving nothing open', async () => {
      const { store } = await build({ closed: true });

      await expect(store.create({ ...NEW_CAREER, driver: { name: '', nation: null } }))
        .rejects.toMatchObject({ code: 'career.driver.unnamed' });
      expect(store.get()).toBeNull();
    });

    it('refuses while a launch is out, leaving the open career as it was', async () => {
      const career = careerWith({});
      const { store, race } = await build({ career });
      race.push(raceSetup({ status: { ...raceSetup().status, phase: 'waiting' } }));
      await settled();

      await expect(store.create(NEW_CAREER)).rejects.toMatchObject({ code: 'run.inFlight' });
      expect(store.get()?.id).toBe(career.id);
    });

    it('starts a career on the default settings, but for any New career was handed', async () => {
      const { store } = await build({ closed: true });
      await store.create({ ...NEW_CAREER, settings: undefined });

      expect(store.get()?.settings).toEqual(DEFAULT_CAREER_SETTINGS);

      await store.create({ ...NEW_CAREER, settings: { allowSameDayEvents: true } });

      expect(store.get()?.settings).toEqual({ ...DEFAULT_CAREER_SETTINGS, allowSameDayEvents: true });
    });
  });

  describe('createChampionship', () => {
    it('draws no sale, a standalone championship having no money', async () => {
      const { store } = await build({ closed: true, onSale: ['one_car', 'two_car'] });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      expect(store.get()?.sale).toBeUndefined();
    });

    it("opens the year's first edition in the class and car asked for, with nothing else on its calendar", async () => {
      const { store } = await build({ closed: true, historic: [historicListing('old-race')] });
      await store.createChampionship(NEW_CHAMPIONSHIP);
      const career = store.get();

      expect(career).toMatchObject({
        kind: 'championship', driver: { name: 'Oksana', nation: 'UKR' }, date: '2030-01-01', money: 0, ledger: [],
      });
      expect(career?.seasons.map((season) => season.entries.length)).toEqual([1]);
      expect(entryOf(career)).toMatchObject({
        edition: 0, entry: 'main', playerSeat: 'seat-2', car: { model: 'test_car' },
      });
      expect(entryOf(career).events.every((event) => event.date.startsWith('2030-'))).toBe(true);
    });

    it('opens with nothing in its rating log, since a standalone championship is never rated', async () => {
      const { store } = await build({ closed: true });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      expect(store.get()?.ratingLog).toEqual([]);
    });

    it('keeps it with the standalone championships, its first autosave beside it', async () => {
      const { store } = await build({ closed: true });
      const files = memoryDisk();
      await store.createChampionship(NEW_CHAMPIONSHIP);
      await store.flush();
      const folder = standaloneFolderOf(store.get()?.id ?? '');

      expect(files.has(path.join(folder, 'career.json'))).toBe(true);
      expect(files.has(path.join(folder, 'saves', 'autosave-1.json'))).toBe(true);
      expect([...files.keys()].some((file) => file.includes(`${path.sep}careers${path.sep}`))).toBe(false);
    });

    it('refuses a car the class does not race', async () => {
      const { store } = await build({ closed: true });

      await expect(store.createChampionship({ ...NEW_CHAMPIONSHIP, car: { model: 'other_car' } }))
        .rejects.toMatchObject({ code: 'standalone.car' });
      expect(store.get()).toBeNull();
    });

    it('refuses a class the championship does not have, and a championship that cannot be raced', async () => {
      const { store } = await build({
        closed: true,
        listings: [makeListing(CUP, { availability: makeAvailability(CUP, { available: false }) })],
      });

      await expect(store.createChampionship({ ...NEW_CHAMPIONSHIP, entry: 'none' }))
        .rejects.toMatchObject({ code: 'series.entry.unknown' });
      await expect(store.createChampionship(NEW_CHAMPIONSHIP))
        .rejects.toMatchObject({ code: 'career.series.unavailable' });
    });

    it('refuses a year a season may not open in', async () => {
      const { store } = await build({ closed: true });

      await expect(store.createChampionship({ ...NEW_CHAMPIONSHIP, year: 2030.5 }))
        .rejects.toMatchObject({ code: 'career.year.invalid' });
    });
  });

  describe('preview', () => {
    it('dates each round in the year asked for, making nothing', async () => {
      const { store } = await build({ closed: true });
      const preview = await store.preview(CUP.id, 2030);

      expect(preview.year).toBe(2030);
      expect(preview.events.map((one) => one.round)).toEqual(['one', 'two']);
      expect(preview.events.every((one) => one.date.startsWith('2030-'))).toBe(true);
      expect(store.get()).toBeNull();
      expect(writeFileMock).not.toHaveBeenCalled();
    });

    it('refuses a championship the library does not hold, and a year out of range', async () => {
      const { store } = await build({ closed: true });

      await expect(store.preview('no-cup', 2030)).rejects.toMatchObject({ code: 'series.notFound' });
      await expect(store.preview(CUP.id, 2030.5)).rejects.toMatchObject({ code: 'career.year.invalid' });
    });
  });

  describe('open', () => {
    // A career.json under championships/ that said no kind was opened as a
    // career, and its next write went to careers/ - a second copy, in the
    // other list.
    it('opens a career as the kind its folder says, whatever its file says', async () => {
      const { store } = await build({ closed: true });
      const { files } = folderDisk();
      const standalone = makeCareer({ id: OTHER_ID, kind: 'championship' });
      putStandalone(files, standalone, { ...profileOf(standalone), kind: undefined });
      await store.open(OTHER_ID);
      await store.flush();

      expect(store.get()?.kind).toBe('championship');
      expect([...files.keys()].some((file) => file.includes(`${path.sep}careers${path.sep}`))).toBe(false);
    });

    it('refuses a career that is not on disk', async () => {
      const { store } = await build({ closed: true });

      await expect(store.open(OTHER_ID)).rejects.toMatchObject({ code: 'career.notFound' });
    });

    // The id names a folder, so anything but a career's id could reach outside
    // the careers folder.
    it('refuses an id that is no career\'s, without reading anything', async () => {
      const { store } = await build({ closed: true });

      await expect(store.open('..\\settings')).rejects.toMatchObject({ code: 'career.notFound' });
      expect(readFileMock).not.toHaveBeenCalled();
    });

    it('sets aside a file that names another career rather than opening it as this one', async () => {
      onDisk([makeCareer({ id: OTHER_ID })], [CAREER_ID]);
      readFileMock.mockResolvedValue(JSON.stringify(makeCareer({ id: OTHER_ID })));
      const { store } = await build({ closed: true });

      await expect(store.open(CAREER_ID)).rejects.toMatchObject({ code: 'career.unreadable' });
      expect(store.get()).toBeNull();
    });

    // Opening read the file before the pending write reached it, so reopening
    // the open career lost whatever had changed since.
    it('keeps a change still waiting to be written when the open career is opened again', async () => {
      const career = careerWith({});
      const { store } = await build({ career });
      // Reads back whatever was written last, as the disk would.
      readFileMock.mockImplementation((async (file: unknown) => JSON.stringify(
        lastWritten(String(file).endsWith('state.json') ? 'state.json' : 'career.json') ?? career,
      )) as unknown as typeof readFile);
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });
      await store.open(career.id);

      expect(entryOf(store.get()).series).toBe(CUP.id);
    });

    it('carries on from the newest save when state.json does not read, setting the file aside', async () => {
      const career = careerWith({}, '2027-03-01');
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      files.set(path.join(folderOf(), 'state.json'), '{ not json');
      putSave(files, 'autosave-1', { ...career, date: '2027-02-01' });
      files.set(saveFile('quicksave'), JSON.stringify({
        ...JSON.parse(files.get(saveFile('autosave-1')) ?? '{}'),
        id: 'quicksave',
        kind: 'quick',
        savedAt: '2027-01-01T08:00:00.000Z',
        date: '2027-02-15',
        state: stateOf({ ...career, date: '2027-02-15' }),
      }));
      await store.open(CAREER_ID);
      await store.flush();

      expect(store.get()).toMatchObject({ date: '2027-02-15', driver: career.driver });
      expect(copyFile).toHaveBeenCalledWith(
        path.join(folderOf(), 'state.json'),
        path.join(folderOf(), 'state.corrupt-1.json'),
        expect.any(Number),
      );
      expect(JSON.parse(files.get(path.join(folderOf(), 'state.json')) ?? '{}').date).toBe('2027-02-15');
    });

    it('carries on from the newest save when state.json is not there', async () => {
      const career = careerWith({}, '2027-03-01');
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      files.delete(path.join(folderOf(), 'state.json'));
      putSave(files, 'autosave-1', { ...career, date: '2027-02-01' });
      await store.open(CAREER_ID);

      expect(store.get()?.date).toBe('2027-02-01');
      expect(copyFile).not.toHaveBeenCalled();
    });

    it('refuses a career with nothing of its state to read', async () => {
      const career = careerWith({});
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      files.set(path.join(folderOf(), 'state.json'), '{ not json');

      await expect(store.open(CAREER_ID)).rejects.toMatchObject({ code: 'career.unreadable' });
      expect(store.get()).toBeNull();
    });

    it('stamps the career as played the moment it opens', async () => {
      const { store } = await build({ career: careerWith({}) });

      expect(store.get()?.playedAt).toBe(NOW.toISOString());
    });

    it('closes whichever career was open, writing it first', async () => {
      const first = careerWith({});
      const second = makeCareer({ ...careerWith({}), id: OTHER_ID });
      const { store } = await build({ career: first });
      onDisk([first, second]);
      await store.setDriver({ name: 'Renamed', nation: null });
      writeFileMock.mockClear();
      await store.open(OTHER_ID);

      expect(store.get()?.id).toBe(OTHER_ID);
      expect(lastWritten('career.json')).toMatchObject({ id: first.id, driver: { name: 'Renamed' } });
    });
  });

  describe('close', () => {
    it('writes the open career and leaves none open', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setDriver({ name: 'Renamed', nation: null });
      writeFileMock.mockClear();
      await store.close();

      expect(store.get()).toBeNull();
      expect(lastWritten('career.json')).toMatchObject({ driver: { name: 'Renamed' } });
    });

    it('tells everyone watching that no career is open', async () => {
      const { store } = await build({ career: careerWith({}) });
      const heard: (Career | null)[] = [];
      store.onChange((career) => heard.push(career));
      await store.close();

      expect(heard).toEqual([null]);
    });

    it('refuses while a launch is out, since its result would land nowhere', async () => {
      const { store, race } = await build({ career: careerWith({}) });
      race.push(raceSetup({ status: { ...raceSetup().status, phase: 'waiting' } }));
      await settled();

      await expect(store.close()).rejects.toMatchObject({ code: 'run.inFlight' });
      expect(store.get()).not.toBeNull();
    });
  });

  describe('remove', () => {
    it('deletes the career\'s folder and answers with the careers left', async () => {
      onDisk([makeCareer({ id: OTHER_ID })]);
      const { store } = await build({ closed: true });
      const left = await store.remove(CAREER_ID);

      expect(rm).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`careers[\\\\/]${CAREER_ID}$`)), { recursive: true });
      expect(left.map((one) => one.id)).toEqual([OTHER_ID]);
    });

    it('deletes a standalone championship from its own folder, answering with those left', async () => {
      const { store } = await build({ closed: true });
      const { files } = folderDisk([makeCareer()]);
      putStandalone(files, makeCareer({ id: OTHER_ID, kind: 'championship' }));

      expect(await store.remove(OTHER_ID)).toEqual([]);
      expect([...files.keys()].some((file) => file.includes(OTHER_ID))).toBe(false);
      expect(files.has(path.join(folderOf(), 'career.json'))).toBe(true);
    });

    it('refuses the career that is open', async () => {
      const career = careerWith({});
      const { store } = await build({ career });

      await expect(store.remove(career.id)).rejects.toMatchObject({ code: 'career.open' });
      expect(rm).not.toHaveBeenCalled();
    });

    it('refuses a career that is not there', async () => {
      jest.mocked(rm).mockRejectedValueOnce(errno('ENOENT'));
      const { store } = await build({ closed: true });

      await expect(store.remove(OTHER_ID)).rejects.toMatchObject({ code: 'career.notFound' });
    });
  });

  describe('folderOf', () => {
    it('answers with the folder a career is kept in', async () => {
      const { store } = await build({ closed: true });

      expect(await store.folderOf(CAREER_ID)).toMatch(new RegExp(`careers[\\\\/]${CAREER_ID}$`));
    });

    it('refuses an id that is no career\'s', async () => {
      const { store } = await build({ closed: true });

      await expect(store.folderOf('..')).rejects.toMatchObject({ code: 'career.notFound' });
    });
  });

  describe('setDriver', () => {
    it('renames the open career\'s driver and changes their nation', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setDriver({ name: ' Oksana ', nation: 'UKR' });

      expect(store.get()?.driver).toEqual({ name: 'Oksana', nation: 'UKR' });
    });

    it('refuses a driver with no name, keeping the one it had', async () => {
      const { store } = await build({ career: careerWith({}) });

      await expect(store.setDriver({ name: ' ', nation: null })).rejects.toMatchObject({ code: 'career.driver.unnamed' });
      expect(store.get()?.driver.name).toBe('Test Driver');
    });

    it('refuses with no career open', async () => {
      const { store } = await build({ closed: true });

      await expect(store.setDriver({ name: 'Oksana', nation: null })).rejects.toMatchObject({ code: 'career.none' });
    });
  });

  describe('setSettings', () => {
    it("sets the open career's own opponents, and follows the app's again on null", async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setSettings({ opponents: { strength: 72, aggression: 55 } });

      expect(store.get()?.settings.opponents).toEqual({ strength: 72, aggression: 55 });

      await store.setSettings({ opponents: null });

      expect(store.get()?.settings.opponents).toBeNull();
    });

    it('changes only what the patch names, read back the tolerant way', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setSettings({ drivingAids: { abs: 0 } });
      await store.setSettings({ opponents: { strength: 140, aggression: 30 } });

      expect(store.get()?.settings).toMatchObject({
        drivingAids: { abs: 0 }, opponents: { strength: 100, aggression: 30 }, historicFrequency: 'off',
      });
    });

    it('writes them to career.json, beside the driver rather than in the state', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setSettings({ allowSameDayEvents: true });
      await store.flush();

      expect((lastWritten('career.json') as Career).settings.allowSameDayEvents).toBe(true);
      expect(lastWritten('state.json')).not.toHaveProperty('settings');
    });

    it('refuses with no career open', async () => {
      const { store } = await build({ closed: true });

      await expect(store.setSettings({ allowSameDayEvents: true })).rejects.toMatchObject({ code: 'career.none' });
    });

    it('notes a change of progression speed in the ledger, moving no money', async () => {
      const { store } = await build({ career: careerWith({}, '2027-04-01') });
      await store.setSettings({ prizeSpeed: 2 });

      expect(store.get()?.settings.prizeSpeed).toBe(2);
      expect(store.get()?.money).toBe(100_000);
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        kind: 'speed', date: '2027-04-01', amount: 0, speed: { from: 1, to: 2 },
      })]);
    });

    it('notes nothing when the speed stays as it was, a speed it cannot run at included', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setSettings({ prizeSpeed: 1 });
      await store.setSettings({ prizeSpeed: 7 });

      expect(store.get()?.settings.prizeSpeed).toBe(1);
      expect(store.get()?.ledger).toEqual([]);
    });

    it('notes a change of rating speed in the rating log, moving no rating', async () => {
      const career = careerWith({}, '2027-04-01');
      const { store } = await build({ career });
      await store.setSettings({ ratingSpeed: 2 });

      expect(store.get()?.settings.ratingSpeed).toBe(2);
      expect(store.get()?.rating).toEqual(career.rating);
      expect(store.get()?.globalRating).toBe(career.globalRating);
      expect(store.get()?.ratingLog).toEqual([expect.objectContaining({
        kind: 'speed', date: '2027-04-01', change: 0, globalChange: 0, speed: { from: 1, to: 2 },
      })]);
      // The prize speed stood still, so the ledger has nothing to say.
      expect(store.get()?.ledger).toEqual([]);
    });

    it('notes nothing in the rating log when the rating speed stays as it was', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setSettings({ ratingSpeed: 1 });

      expect(store.get()?.ratingLog).toEqual([]);
    });

    it('notes no rating line for a change of prize speed alone', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setSettings({ prizeSpeed: 2 });

      expect(store.get()?.ratingLog).toEqual([]);
    });
  });

  describe('calendar', () => {
    it('starts a new career on 1 January of the year it asks for, the whole season ahead', async () => {
      const { store } = await build();
      await store.calendar();

      expect(store.get()).toMatchObject({ startDate: '2027-01-01', date: '2027-01-01' });
      expect(store.get()?.seasons).toHaveLength(1);
    });

    it('refuses with no career open', async () => {
      const { store } = await build({ closed: true });

      await expect(store.calendar()).rejects.toMatchObject({ code: 'career.none' });
    });

    it('writes the career in one step, through a file beside it', async () => {
      const { store } = await build();
      await store.calendar();
      await store.flush();

      expect(writeFileMock).toHaveBeenCalledWith(expect.stringContaining('career.json.tmp'), expect.any(String), 'utf8');
      expect(rename).toHaveBeenCalledWith(
        expect.stringContaining('career.json.tmp'),
        expect.stringMatching(/career\.json$/),
      );
    });

    it("lists the library's championships the career could enter", async () => {
      const { store } = await build();
      const calendar = await store.calendar();

      expect(calendar.events.length).toBeGreaterThan(0);
      expect(calendar.events.every((event) => event.series === CUP.id && !event.enrolled)).toBe(true);
    });

    it("draws the season's historic events when the career starts, on weekdays only", async () => {
      const { store } = await build({
        historic: ['h1', 'h2', 'h3', 'h4'].map(historicListing),
        careerSettings: { historicFrequency: 'quarterly' },
      });
      await store.calendar();
      const season = store.get()?.seasons[0];
      const drawn = season?.historicEvents ?? [];

      expect(season?.historicDrawn).toBe(true);
      expect(drawn).toHaveLength(4);
      expect(drawn.every((one) => [1, 2, 3, 4, 5].includes(weekdayOf(one.date)))).toBe(true);
      // Open to enter rather than entered: only an invitation accepted, or an
      // entry paid for, puts the player in one.
      expect(season?.entries.filter((one) => one.historic)).toEqual([]);
    });

    it('never draws a season twice', async () => {
      const { store } = await build({
        historic: ['h1', 'h2', 'h3', 'h4'].map(historicListing),
        careerSettings: { historicFrequency: 'quarterly' },
      });
      await store.calendar();
      const first = store.get()?.seasons[0].historicEvents?.map((one) => one.date);
      await store.calendar();

      expect(store.get()?.seasons[0].historicEvents?.map((one) => one.date)).toEqual(first);
    });

    it('draws a season it could not read the pool for on a later read', async () => {
      const { store, historic } = await build({
        historic: ['h1', 'h2', 'h3', 'h4'].map(historicListing),
        careerSettings: { historicFrequency: 'quarterly' },
        closed: true,
      });
      historic.failList(new Error('install not located'));
      await store.create(newCareer({ historicFrequency: 'quarterly' }));

      expect(store.get()?.seasons[0].historicDrawn).toBeFalsy();

      historic.failList(null);
      await store.calendar();

      expect(store.get()?.seasons[0].historicDrawn).toBe(true);
      expect(store.get()?.seasons[0].historicEvents).toHaveLength(4);
    });

    it('leaves out a historic event switched off', async () => {
      const { store } = await build({
        historic: ['h1', 'h2'].map(historicListing),
        careerSettings: { historicFrequency: 'quarterly' },
        settings: { historicActive: { h1: false } },
      });
      await store.calendar();

      expect(store.get()?.seasons[0].historicEvents?.map((one) => one.series)).toEqual(['h2']);
    });

    it("sends each drawn event's invitations four weeks ahead of it, or as the season is drawn when sooner", async () => {
      const { store } = await build({
        historic: ['h1', 'h2', 'h3', 'h4'].map(historicListing),
        careerSettings: { historicFrequency: 'quarterly' },
      });
      await store.calendar();
      const drawn = store.get()?.seasons[0].historicEvents ?? [];

      expect(drawn.map((one) => one.invitations)).toEqual(drawn.map((one) => {
        const lead = addDays(one.date, -28);

        return lead > '2027-01-01' ? lead : '2027-01-01';
      }));
    });

    it('lists a drawn event nobody has entered, saying where its invitation stands', async () => {
      const { store } = await build({ career: invited() });
      const calendar = await store.calendar();

      expect(calendar.events.find((event) => event.series === 'h1')).toMatchObject({
        round: 'only', date: '2027-02-03', enrolled: false, historic: true, invitation: { state: 'awaiting', chance: 100 },
      });
    });

    // Fixed: every read used to queue behind whatever command was running, so
    // the calendar hung for as long as a launch took to reach Content Manager.
    it('answers while a command is still running, once the season is drawn', async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] });
      const { store, race } = await build({ career });
      race.load = () => new Promise(() => {});
      void store.launch({ series: CUP.id, round: 'one' });

      await expect(store.calendar()).resolves.toMatchObject({ season: 0 });
    });
  });

  describe('enrol', () => {
    it('refuses a standalone championship anything but the championship it races', async () => {
      const { store } = await build({ closed: true });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      await expect(store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'standalone.enter' });
    });

    it('turns down the offers for the edition still waiting, entering on the player\'s own', async () => {
      const { store } = await build({ career: offered([seatOffer()]), listings: [makeListing(TEAMED)] });
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });

      expect(mailOf(store.get(), OFFER_MAIL)?.reply).toEqual({ answer: 'declined', on: '2027-01-05' });
      expect(entryOf(store.get()).contract).toBeUndefined();
    });

    it("enters the class in the player's seat and dates every round of the edition", async () => {
      const { store } = await build();
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });
      const entry = entryOf(store.get());

      expect(entry).toMatchObject({
        entry: 'main', playerSeat: 'seat-2', car: { model: 'test_car', source: 'rented' },
      });
      expect(entry.events.map((event) => event.round)).toEqual(['one', 'two']);
      expect(entry.events.every((event) => event.status === 'scheduled')).toBe(true);
    });

    it("keeps a copy of the championship the library's edits never reach", async () => {
      const library = makeChampionship();
      const { store } = await build({ listings: [makeListing(library)] });
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });
      library.rounds[0].name = 'Renamed since';

      expect(entryOf(store.get()).championship.rounds[0].name).toBe('Round one');
    });

    it('refuses a championship the library does not hold', async () => {
      const { store } = await build();

      await expect(store.enrol({ series: 'nowhere', entry: 'main', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'series.notFound' });
    });

    it('refuses a championship the install cannot race', async () => {
      const { store } = await build({
        listings: [makeListing(CUP, { availability: makeAvailability(CUP, { available: false }) })],
      });

      await expect(store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'career.series.unavailable' });
    });

    it("refuses a class above the career's level", async () => {
      const ladder = makeChampionship({
        id: 'ladder',
        entries: [
          { ...CUP.entries[0], id: 'pro', ladder: { ...CUP.entries[0].ladder, tier: 1 } },
          { ...CUP.entries[0], id: 'am' },
        ],
      });
      const { store } = await build({ listings: [makeListing(ladder)] });

      await expect(store.enrol({ series: 'ladder', entry: 'pro', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'career.entry.ineligible' });
    });

    describe('on the rung below the career\'s best', () => {
      /**
       * The cup with a road class at each of tiers 2 and 3.
       */
      const ladder = makeChampionship({
        entries: [
          { ...CUP.entries[0], id: 'two', ladder: { discipline: Discipline.ROAD, tier: 2 } },
          { ...CUP.entries[0], id: 'three', ladder: { discipline: Discipline.ROAD, tier: 3 } },
        ],
      });

      /**
       * A career on the bottom rung in road but tier 2 in sportscar.
       */
      const career = makeCareer({
        ...careerWith({}),
        level: { ...careerWith({}).level, [Discipline.SPORTSCAR]: 2 },
        rating: { ...careerWith({}).rating, [Discipline.SPORTSCAR]: ratingFloor(2) },
      });

      it('enters a class a rung above the discipline\'s own level, one below the best', async () => {
        const { store } = await build({ career, listings: [makeListing(ladder)] });
        await store.enrol({ series: CUP.id, entry: 'three', car: { model: 'test_car' } });

        expect(entryOf(store.get()).entry).toBe('three');
      });

      it('lifts the discipline to the floor of the rung it entered at, saying so', async () => {
        const { store } = await build({ career, listings: [makeListing(ladder)] });
        await store.enrol({ series: CUP.id, entry: 'three', car: { model: 'test_car' } });

        expect(store.get()?.rating.road).toBe(ratingFloor(3));
        expect(store.get()?.level.road).toBe(3);
        expect(store.get()?.globalRating).toBe(career.globalRating);
        expect(store.get()?.ratingLog).toEqual([expect.objectContaining({
          key: `lift:0:${CUP.id}:0`,
          kind: 'lift',
          discipline: Discipline.ROAD,
          change: ratingFloor(3) - career.rating.road,
          rating: ratingFloor(3),
          tier: 3,
        })]);
      });

      it('refuses a class higher than the rung below the best, lifting nothing', async () => {
        const { store } = await build({ career, listings: [makeListing(ladder)] });

        await expect(store.enrol({ series: CUP.id, entry: 'two', car: { model: 'test_car' } }))
          .rejects.toMatchObject({ code: 'career.entry.ineligible' });
        expect(store.get()?.rating).toEqual(career.rating);
        expect(store.get()?.ratingLog).toEqual([]);
      });
    });

    it('refuses to enter one edition twice', async () => {
      const { store } = await build();
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });

      await expect(store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'career.entry.enrolled' });
    });

    it('refuses an edition whose every round is behind the clock', async () => {
      const career = careerWith({}, '2027-12-30');
      const { store } = await build({ career });

      await expect(store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'career.edition.over' });
    });

    it("enters a car the garage holds owned, in the garage's livery whatever was asked", async () => {
      const { store } = await build({ career: garaged() });
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car', skin: 'red' } });

      expect(entryOf(store.get()).car).toEqual({ model: 'test_car', skin: 'blue', source: 'owned' });
    });

    it('enters any other car rented, in the livery picked', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car', skin: 'red' } });

      expect(entryOf(store.get()).car).toEqual({ model: 'test_car', skin: 'red', source: 'rented' });
    });

    it('refuses a car the class cannot race at the round entering starts from', async () => {
      const availability = makeAvailability(CUP);
      const { store } = await build({
        career: careerWith({}),
        listings: [makeListing(CUP, {
          availability: {
            ...availability,
            rounds: availability.rounds.map((one) => (one.round === 'one' ? {
              ...one, entries: [{ entry: 'main', eligible: ['other_car'], missing: [], enough: true }],
            } : one)),
          },
        })],
      });

      await expect(store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } }))
        .rejects.toMatchObject({ code: 'career.car.ineligible' });
    });

    it('tells everyone watching', async () => {
      const { store } = await build();
      const seen: (Career | null)[] = [];
      store.onChange((career) => seen.push(career));
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });

      expect(seen.at(-1)?.seasons[0].entries).toHaveLength(1);
    });

    describe('a historic event the season drew', () => {
      it("enters it at its own cost in the class's last seat, the class's fee over the event's", async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car', skin: 'red' } });

        expect(entryOf(store.get(), 'h1')).toMatchObject({
          historic: true,
          edition: 0,
          entry: 'main',
          playerSeat: 'seat-2',
          car: { model: 'test_car', skin: 'red', source: 'rented' },
          events: [{
            round: 'only', raceId: H1_RACE, date: '2027-02-03', entryFee: 2_500, status: 'scheduled',
          }],
        });
      });

      it("enters a car the garage holds owned, in the garage's livery", async () => {
        const career = garaged();
        const { store } = await build({
          career: makeCareer({ ...career, seasons: [{ ...career.seasons[0], historicEvents: [drawnHistoric()] }] }),
        });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car', skin: 'red' } });

        expect(entryOf(store.get(), 'h1').car).toEqual({ model: 'test_car', skin: 'blue', source: 'owned' });
      });

      it("enters a class above the career's level, since a historic event is open to anyone", async () => {
        const draw = drawnHistoric();
        const top = {
          ...draw.championship,
          entries: [makeClassEntry({ ladder: { discipline: Discipline.SINGLE_SEATER, tier: 1 } })],
        };
        const { store } = await build({ career: careerWith({ historicEvents: [{ ...draw, championship: top }] }) });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });

        expect(entryOf(store.get(), 'h1').entry).toBe('main');
      });

      it('refuses while an invitation to it waits to be answered, which is the way in for nothing', async () => {
        const { store } = await build({ career: invited() });

        await expect(store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } }))
          .rejects.toMatchObject({ code: 'historic.invited' });
      });

      it('enters it at its own cost once its invitation is declined', async () => {
        const { store } = await build({ career: invited() });
        await store.answer({ mail: H1_INVITE, answer: 'declined' });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });

        expect(entryOf(store.get(), 'h1').car.source).toBe('rented');
      });

      it('refuses an event the career is in already', async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });

        await expect(store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } }))
          .rejects.toMatchObject({ code: 'career.entry.enrolled' });
      });

      it('refuses an event whose day is behind the clock', async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }, '2027-02-10') });

        await expect(store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } }))
          .rejects.toMatchObject({ code: 'career.edition.over' });
      });

      it('refuses a car the class cannot race', async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });

        await expect(store.enrol({ series: 'h1', entry: 'main', car: { model: 'other_car' } }))
          .rejects.toMatchObject({ code: 'career.car.ineligible' });
      });
    });
  });

  describe('buyCar', () => {
    it('buys a car into the garage in the livery picked, and writes what it cost', async () => {
      const { store } = await build({ career: careerWith({}), cars: [TEST_CAR], prices: PRICES });
      await store.buyCar({ model: 'test_car', skin: 'blue' });

      expect(store.get()?.money).toBe(60_000);
      expect(store.get()?.garage).toEqual([{
        model: 'test_car', skin: 'blue', paid: 40_000, listed: 40_000, bought: '2027-01-01',
      }]);
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        kind: 'purchase', amount: -40_000, car: { model: 'test_car', name: 'Car test_car', livery: 'Livery blue' },
      })]);
    });

    it("buys a car on this week's sale at its sale price, keeping the price it was listed at", async () => {
      const career = makeCareer({
        ...careerWith({}),
        sale: { week: '2026-12-28', headline: { model: 'test_car', off: 40 }, deals: [] },
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.buyCar({ model: 'test_car', skin: 'blue' });

      expect(store.get()?.money).toBe(76_000);
      expect(store.get()?.garage[0]).toMatchObject({ paid: 24_000, listed: 40_000 });
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        kind: 'purchase', amount: -24_000, car: expect.objectContaining({ off: 40, headline: true }),
      })]);
    });

    it('charges the listed price once the week of its sale has passed', async () => {
      const career = makeCareer({
        ...careerWith({}, '2027-01-04'),
        sale: { week: '2026-12-28', headline: { model: 'test_car', off: 40 }, deals: [] },
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.buyCar({ model: 'test_car' });

      expect(store.get()?.money).toBe(60_000);
    });

    it('buys a car in its first livery when none is picked', async () => {
      const { store } = await build({ career: careerWith({}), cars: [TEST_CAR], prices: PRICES });
      await store.buyCar({ model: 'test_car' });

      expect(store.get()?.garage[0].skin).toBe('red');
    });

    it('races a car being rented owned from then on, in the livery bought', async () => {
      const career = careerWith({
        entries: [makeEntry({
          car: { model: 'test_car', skin: 'red', source: 'rented' }, events: [makeEvent('one', '2027-03-07')],
        })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.buyCar({ model: 'test_car', skin: 'blue' });

      expect(entryOf(store.get()).car).toEqual({ model: 'test_car', skin: 'blue', source: 'owned' });
    });

    it('refuses a car the garage holds already', async () => {
      const { store } = await build({ career: garaged(), cars: [TEST_CAR], prices: PRICES });

      await expect(store.buyCar({ model: 'test_car' })).rejects.toMatchObject({ code: 'career.car.owned' });
    });

    it('refuses a car the library does not hold', async () => {
      const { store } = await build({ career: careerWith({}), cars: [TEST_CAR], prices: PRICES });

      await expect(store.buyCar({ model: 'gone_car' }))
        .rejects.toMatchObject({ code: 'career.car.unknown', params: { car: 'gone_car' } });
    });

    it('refuses a livery the car does not have', async () => {
      const { store } = await build({ career: careerWith({}), cars: [TEST_CAR], prices: PRICES });

      await expect(store.buyCar({ model: 'test_car', skin: 'gold' }))
        .rejects.toMatchObject({ code: 'career.car.livery' });
    });

    it('refuses a car the career cannot pay for, spending nothing', async () => {
      const career = makeCareer({ ...careerWith({}), money: 30_000 });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      await expect(store.buyCar({ model: 'test_car' }))
        .rejects.toMatchObject({ code: 'career.car.short', params: { price: 40_000, money: 30_000 } });
      expect(store.get()?.money).toBe(30_000);
      expect(store.get()?.garage).toEqual([]);
    });

    it('refuses a standalone championship, which has no money', async () => {
      const { store } = await build({ closed: true, cars: [TEST_CAR], prices: PRICES });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      await expect(store.buyCar({ model: 'test_car' })).rejects.toMatchObject({ code: 'standalone.garage' });
    });

    describe('with a main sponsor backing a car', () => {
      const backed = (): Career => makeCareer({
        ...careerWith({}), sponsors: [sponsorDeal({ perks: [{ kind: 'carBacking', share: 50 }] })],
      });

      it('spends nothing of it unasked', async () => {
        const { store } = await build({ career: backed(), cars: [TEST_CAR], prices: PRICES });
        await store.buyCar({ model: 'test_car' });

        expect(store.get()?.money).toBe(60_000);
        expect(store.get()?.garage[0].paid).toBe(40_000);
        expect(store.get()?.ledger.filter((line) => line.kind === 'sponsor')).toEqual([]);
      });

      it("has the sponsor pay its share of a car the career's rung races", async () => {
        const { store } = await build({ career: backed(), cars: [TEST_CAR], prices: PRICES });
        await store.buyCar({ model: 'test_car', backed: true });

        expect(store.get()?.money).toBe(80_000);
        expect(store.get()?.ledger).toContainEqual(expect.objectContaining({
          key: 'sponsor:sponsor:test-cup/zero@0.0:car', kind: 'sponsor', amount: 20_000, car: { model: 'test_car', name: 'Car test_car' },
        }));
      });

      // Guards a fix: the garage recorded the whole price, so selling the car
      // straight back turned the sponsor's share into cash.
      it('keeps what the career paid as the price, so selling it back makes nothing', async () => {
        const { store } = await build({ career: backed(), cars: [TEST_CAR], prices: PRICES });
        await store.buyCar({ model: 'test_car', backed: true });

        expect(store.get()?.garage[0].paid).toBe(20_000);
        await store.sellCar('test_car');
        expect(store.get()?.money).toBe(100_000);
      });

      it('backs one car a deal', async () => {
        const { store } = await build({ career: backed(), cars: [TEST_CAR], prices: PRICES });
        await store.buyCar({ model: 'test_car', backed: true });
        await store.sellCar('test_car');

        await expect(store.buyCar({ model: 'test_car', backed: true })).rejects.toMatchObject({ code: 'sponsor.backing.none' });
        expect(store.get()?.ledger.filter((line) => line.kind === 'sponsor')).toHaveLength(1);
      });

      it('backs only a car of the discipline a deal covering one covers', async () => {
        const career = makeCareer({
          ...careerWith({}),
          sponsors: [sponsorDeal({ covers: Discipline.SINGLE_SEATER, perks: [{ kind: 'carBacking', share: 50 }] })],
        });
        const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

        await expect(store.buyCar({ model: 'test_car', backed: true })).rejects.toMatchObject({ code: 'sponsor.backing.none' });
        expect(store.get()?.ledger.filter((line) => line.kind === 'sponsor')).toEqual([]);
      });

      it('judges the rung in the discipline it covers, not the career best', async () => {
        // The car races road at tier 4, a rung above where this career stands in road.
        const career = makeCareer({
          ...careerWith({}),
          level: { ...careerWith({}).level, [Discipline.ROAD]: 5 },
          sponsors: [sponsorDeal({ covers: Discipline.ROAD, perks: [{ kind: 'carBacking', share: 50 }] })],
        });
        const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

        await expect(store.buyCar({ model: 'test_car', backed: true })).rejects.toMatchObject({ code: 'sponsor.backing.none' });
      });

      it('backs a car of the discipline it covers', async () => {
        const career = makeCareer({
          ...careerWith({}),
          sponsors: [sponsorDeal({ covers: Discipline.ROAD, perks: [{ kind: 'carBacking', share: 50 }] })],
        });
        const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
        await store.buyCar({ model: 'test_car', backed: true });

        expect(store.get()?.money).toBe(80_000);
      });

      it('lets the career buy a car it could afford only with the backing', async () => {
        const career = makeCareer({ ...backed(), money: 25_000 });
        const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
        await store.buyCar({ model: 'test_car', backed: true });

        expect(store.get()?.money).toBe(5_000);
      });
    });
  });

  describe('carBacking', () => {
    const backing = sponsorDeal({ perks: [{ kind: 'carBacking', share: 50 }] });

    it("says who can pay how much of which cars, until the deal's year runs out", async () => {
      const career = makeCareer({ ...careerWith({}), sponsors: [backing] });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      expect(await store.carBacking()).toEqual({
        sponsor: 'Halden Lubricants', share: 50, until: '2027-12-01', models: ['test_car'],
      });
    });

    it('lists no car above the rung the deal reads on', async () => {
      const level = { ...careerWith({}).level, [Discipline.ROAD]: 5 };
      const career = makeCareer({ ...careerWith({}), level, sponsors: [{ ...backing, covers: Discipline.ROAD }] });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      expect((await store.carBacking())?.models).toEqual([]);
    });

    it('says nothing with no backing, or once it has paid for a car', async () => {
      const career = makeCareer({ ...careerWith({}), sponsors: [backing] });
      const none = await build({ career: careerWith({}) });
      expect(await none.store.carBacking()).toBeNull();

      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.buyCar({ model: 'test_car', backed: true });

      expect(await store.carBacking()).toBeNull();
    });

    it('says nothing in a standalone championship', async () => {
      const { store } = await build({ closed: true });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      expect(await store.carBacking()).toBeNull();
    });
  });

  describe('sellCar', () => {
    it('sells a car for what it is worth today and takes it out of the garage', async () => {
      const { store } = await build({ career: garaged(), cars: [TEST_CAR], prices: PRICES });
      await store.sellCar('test_car');

      // A year after it was bought, 7.5% under what was paid.
      expect(store.get()?.money).toBe(137_000);
      expect(store.get()?.garage).toEqual([]);
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        kind: 'sale', amount: 37_000, car: expect.objectContaining({ paid: 40_000, bought: '2026-01-01' }),
      })]);
    });

    it('races the rest of the rounds rented, in the livery the car wore', async () => {
      const career = garaged([makeEntry({
        car: { model: 'test_car', skin: 'blue', source: 'owned' }, events: [makeEvent('one', '2027-03-07')],
      })]);
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.sellCar('test_car');

      expect(entryOf(store.get()).car).toEqual({ model: 'test_car', skin: 'blue', source: 'rented' });
    });

    it('refuses a car the garage does not hold', async () => {
      const { store } = await build({ career: careerWith({}), cars: [TEST_CAR], prices: PRICES });

      await expect(store.sellCar('test_car')).rejects.toMatchObject({ code: 'career.car.notOwned' });
    });

    it('refuses a car a round is under way in, until the round is over', async () => {
      const career = garaged([makeEntry({
        car: { model: 'test_car', skin: 'blue', source: 'owned' },
        events: [makeEvent('one', '2027-01-01', { sessions: [record(0)] })],
      })]);
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      await expect(store.sellCar('test_car')).rejects.toMatchObject({ code: 'career.car.racing' });
      expect(store.get()?.garage).toHaveLength(1);
    });
  });

  describe('repaintCar', () => {
    it('costs nothing and writes no line with a sponsor paying for repaints', async () => {
      const career = makeCareer({
        ...garaged(), sponsors: [sponsorDeal({ slot: 'partner', perks: [{ kind: 'repaints' }] })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.repaintCar({ model: 'test_car', skin: 'red' });

      expect(store.get()?.money).toBe(100_000);
      expect(store.get()?.garage[0].skin).toBe('red');
      expect(store.get()?.ledger).toEqual([]);
    });

    it('charges a repaint off the price a car was listed at, whatever a sale took off it', async () => {
      const career = makeCareer({
        ...garaged(),
        garage: [{
          model: 'test_car', skin: 'blue', paid: 24_000, listed: 40_000, bought: '2026-01-01',
        }],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.repaintCar({ model: 'test_car', skin: 'red' });

      expect(store.get()?.money).toBe(99_400);
    });

    it('charges a repaint off its listed price and paints the car at once, every round to come included', async () => {
      const career = garaged([makeEntry({
        car: { model: 'test_car', skin: 'blue', source: 'owned' }, events: [makeEvent('one', '2027-03-07')],
      })]);
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.repaintCar({ model: 'test_car', skin: 'red' });

      expect(store.get()?.money).toBe(99_400);
      expect(store.get()?.garage[0].skin).toBe('red');
      expect(entryOf(store.get()).car).toEqual({ model: 'test_car', skin: 'red', source: 'owned' });
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        kind: 'repaint', amount: -600, car: expect.objectContaining({ from: 'Livery blue', livery: 'Livery red' }),
      })]);
    });

    it('refuses the livery the car wears already', async () => {
      const { store } = await build({ career: garaged(), cars: [TEST_CAR], prices: PRICES });

      await expect(store.repaintCar({ model: 'test_car', skin: 'blue' }))
        .rejects.toMatchObject({ code: 'career.car.sameLivery' });
    });

    it('refuses a livery the car does not have', async () => {
      const { store } = await build({ career: garaged(), cars: [TEST_CAR], prices: PRICES });

      await expect(store.repaintCar({ model: 'test_car', skin: 'gold' }))
        .rejects.toMatchObject({ code: 'career.car.livery' });
    });

    it('refuses a repaint the career cannot pay for', async () => {
      const { store } = await build({ career: garaged([], 500), cars: [TEST_CAR], prices: PRICES });

      await expect(store.repaintCar({ model: 'test_car', skin: 'red' }))
        .rejects.toMatchObject({ code: 'career.car.short', params: { price: 600, money: 500 } });
    });

    it('refuses a car the garage does not hold', async () => {
      const { store } = await build({ career: careerWith({}), cars: [TEST_CAR], prices: PRICES });

      await expect(store.repaintCar({ model: 'test_car', skin: 'red' }))
        .rejects.toMatchObject({ code: 'career.car.notOwned' });
    });
  });

  describe('withdraw', () => {
    it('refuses to give a standalone championship up', async () => {
      const { store } = await build({ closed: true });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      await expect(store.withdraw({ series: CUP.id, entry: 'main' })).rejects.toMatchObject({ code: 'standalone.withdraw' });
    });

    it('gives up every round still to come and keeps what was raced', async () => {
      const career = careerWith({
        entries: [makeEntry({
          events: [
            makeEvent('one', '2027-01-01', { status: 'raced' }),
            makeEvent('two', '2027-06-06'),
          ],
        })],
      });
      const { store } = await build({ career });
      await store.withdraw({ series: CUP.id, entry: 'main' });
      const entry = entryOf(store.get());

      expect(entry.withdrawn).toBe(true);
      expect(entry.events.map((event) => event.status)).toEqual(['raced', 'missed']);
    });

    it('refuses a class the career is not in', async () => {
      const { store } = await build({ career: careerWith({}) });

      await expect(store.withdraw({ series: CUP.id, entry: 'main' }))
        .rejects.toMatchObject({ code: 'career.entry.notEnrolled' });
    });

    // Fixed: withdrawing while a session was out at the game marked its round
    // missed, and the result landed on nothing when it came back.
    it('refuses while a session of its own round is out at the game', async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] });
      const { store, race } = await build({ career });
      race.setProgress({ raceId: 'test-cup/one', completed: 0, inFlight: true });

      await expect(store.withdraw({ series: CUP.id, entry: 'main' })).rejects.toMatchObject({ code: 'run.inFlight' });
    });

    it('lets a championship go while a session of another is out at the game', async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-06-06')] })] });
      const { store, race } = await build({ career });
      race.setProgress({ raceId: 'other-cup/one', completed: 0, inFlight: true });
      await store.withdraw({ series: CUP.id, entry: 'main' });

      expect(entryOf(store.get()).withdrawn).toBe(true);
    });

    // Fixed: Decline was offered part-way through an event, and taking it threw
    // away the sessions the player had driven.
    it('refuses to decline a historic event already begun', async () => {
      const event = historicListing('h1').series;
      const career = careerWith({
        historicEvents: [drawnHistoric()],
        entries: [makeEntry({
          series: 'h1',
          championship: event,
          historic: true,
          events: [makeEvent('only', '2027-01-01', { sessions: [record(0)] })],
        })],
      });
      const { store } = await build({ career });

      await expect(store.withdraw({ series: 'h1', entry: 'main' }))
        .rejects.toMatchObject({ code: 'historic.started' });
    });

    it('leaves a drawn historic event altogether, open to enter again', async () => {
      const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });
      await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });
      await store.withdraw({ series: 'h1', entry: 'main' });

      expect(store.get()?.seasons[0].entries).toEqual([]);
      expect(drawOn(store.get())).toBeDefined();

      await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });

      expect(entryOf(store.get(), 'h1').withdrawn).toBeUndefined();
    });

    it('declines the invitation to a drawn historic event it accepted', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'accepted' });
      await store.withdraw({ series: 'h1', entry: 'main' });

      expect(store.get()?.seasons[0].entries).toEqual([]);
      expect(mailOf(store.get())?.reply).toEqual({ answer: 'declined', on: '2027-01-10' });
    });

    describe('under a contract', () => {
      it('terminates it, paying the release fee and ending it on the day', async () => {
        const { store } = await build({ career: contracted(), listings: [makeListing(TEAMED)] });
        await store.withdraw({ series: CUP.id, entry: 'main' });
        const career = store.get();

        // Two rounds left at a fine of 1,000 each: a quarter of each is less
        // than one whole fine, so one whole fine it is.
        expect(career?.ledger).toContainEqual(expect.objectContaining({
          key: `release:${OFFER_MAIL}`, kind: 'release', amount: -1_000, place: 2, team: 'Indie Racing',
        }));
        expect(career?.money).toBe(99_000);
        expect(entryOf(career).contract?.ended).toBe('2027-01-05');
        expect(entryOf(career).withdrawn).toBe(true);
      });

      it('fines none of the rounds it gave up', async () => {
        const { store } = await build({ career: contracted(), listings: [makeListing(TEAMED)] });
        await store.withdraw({ series: CUP.id, entry: 'main' });
        await store.advanceTo('2027-07-01', true);

        expect(store.get()?.ledger.filter((line) => line.kind === 'fine')).toEqual([]);
      });

      it('gives half of what is left of a paid seat back, and charges no release fee', async () => {
        const { store } = await build({
          career: contracted({
            team: 'priv', teamName: 'Privateer Racing', seat: 'priv-2', pay: 'seat', amount: 6_000, prizeShare: 100,
          }),
          listings: [makeListing(TEAMED)],
        });
        await store.withdraw({ series: CUP.id, entry: 'main' });
        const career = store.get();

        expect(career?.ledger.map((line) => [line.kind, line.amount])).toEqual([['refund', 2_000]]);
        expect(career?.money).toBe(102_000);
      });

      it('refuses while the career cannot pay the release fee, leaving the contract standing', async () => {
        const { store } = await build({ career: contracted({}, 500), listings: [makeListing(TEAMED)] });

        await expect(store.withdraw({ series: CUP.id, entry: 'main' }))
          .rejects.toMatchObject({ code: 'contract.release.short' });
        expect(entryOf(store.get()).withdrawn).toBeUndefined();
        expect(entryOf(store.get()).contract?.ended).toBeUndefined();
      });
    });
  });

  describe('sending seat offers', () => {
    it('sends the teams that call as one mail, eight weeks before the edition opens', async () => {
      const career = careerWith({});
      const { championship, teams, day } = drawingCup(career);
      const { store } = await build({
        career: { ...career, date: addDays(day, -1) },
        listings: [makeListing(championship)],
        cars: [TEST_CAR],
      });

      expect(store.get()?.inbox).toEqual([]);

      await store.advanceTo(day);
      const mail = mailOf(store.get(), offerId(championship.id, 0, 0));

      expect(store.get()?.inbox).toHaveLength(1);
      expect(mail).toMatchObject({ kind: 'offer', arrived: day, opened: false });
      expect(mail?.offers?.map((one) => one.team)).toEqual(teams);
      expect(store.get()?.seasons[0].offersDrawn).toEqual([`${championship.id}:0`]);
    });

    it('draws an edition once, sending nothing more however far the clock moves', async () => {
      const career = careerWith({});
      const { championship, day } = drawingCup(career);
      const { store } = await build({ career: { ...career, date: day }, listings: [makeListing(championship)] });
      await store.answer({ mail: offerId(championship.id, 0, 0), answer: 'declined' });
      await store.advanceTo(addDays(day, 7));

      expect(store.get()?.inbox).toHaveLength(1);
    });

    it('sends none for an edition the player has already entered', async () => {
      const career = careerWith({});
      const { championship, day } = drawingCup(career);
      const entered = careerWith({
        entries: [makeEntry({ series: championship.id, championship, events: [makeEvent('one', '2027-12-05')] })],
      }, day);
      const { store } = await build({ career: entered, listings: [makeListing(championship)] });

      expect(store.get()?.inbox).toEqual([]);
    });
  });

  describe('a team deciding whether to keep the player on', () => {
    /**
     * The teamed cup running twice a year, under its own id.
     */
    const HALVES: Championship = { ...TEAMED, id: 'halves-cup', seasonLength: SeasonLength.HALF_YEAR };

    /**
     * A career that raced the first half under a contract with the cup's
     * independent, keeping the player on in the top 3 of six, and the day the
     * second half's offers go out.
     * @param place The player's place in the class's table, or null for none
     * @param mate Their teammate's place
     * @param over What else to change about the career
     * @returns The career and the day
     */
    const decided = (place: number | null, mate = 6, over: Partial<Career> = {}) => {
      const base = careerWith({});
      const season = base.seasons[0];
      const second = materialiseEvents(HALVES, season, 1, season.startDate, 'main');
      const day = offerDay(second[0].date);
      const row = (seat: string, position: number) => ({
        seat, driver: seat, team: 'indie', position, points: 0, wins: 0, podiums: 0, bestFinish: position, races: 2,
      });
      const entry = makeEntry({
        series: HALVES.id,
        championship: HALVES,
        playerSeat: 'indie-2',
        contract: {
          ...INDIE_TERMS, feeCover: 0.5, keep: 3, offer: offerId(HALVES.id, 0, 0), signed: '2027-01-01',
        },
        events: [makeEvent('one', '2027-01-03', { status: 'raced' }), makeEvent('two', '2027-01-04', { status: 'raced' })],
        standings: {
          classes: [{
            entry: 'main', name: 'Main', drivers: [...(place === null ? [] : [row('indie-2', place)]), row('indie-1', mate)], teams: [],
          }],
          updatedAt: '',
        },
      });
      const career = careerWith({ entries: [entry], offersDrawn: [`${HALVES.id}:0`] }, addDays(day, -1));

      return { career: { ...career, ...over }, day };
    };

    it('leads the next half\'s offers with the renewal of a player who met the target, better after a podium', async () => {
      const { career, day } = decided(2);
      const { store } = await build({ career, listings: [makeListing(HALVES)], cars: [TEST_CAR] });
      await store.advanceTo(day);
      const [first] = mailOf(store.get(), offerId(HALVES.id, 0, 1))?.offers ?? [];

      expect(first).toMatchObject({
        team: 'indie', feeCover: 1, prizeShare: 55, renews: { season: 0, edition: 0, place: 2, feeCover: 0.5 },
      });
      expect(entryOf(store.get(), HALVES.id).contract?.kept).toBe('offered');
    });

    it('marks the contract renewed once its renewal is signed', async () => {
      const { career, day } = decided(2);
      const { store } = await build({ career, listings: [makeListing(HALVES)], cars: [TEST_CAR] });
      await store.advanceTo(day);
      await store.answer({ mail: offerId(HALVES.id, 0, 1), answer: 'accepted', offer: { entry: 'main', team: 'indie' } });
      const runs = store.get()?.seasons[0].entries.filter((one) => one.series === HALVES.id) ?? [];

      expect(runs.map((one) => [one.edition, one.contract?.kept, !!one.contract?.renews])).toEqual([
        [0, 'renewed', false], [1, undefined, true],
      ]);
    });

    it('keeps on a player behind the target but ahead of their teammate', async () => {
      const { career, day } = decided(4, 5);
      const { store } = await build({ career, listings: [makeListing(HALVES)], cars: [TEST_CAR] });
      await store.advanceTo(day);

      expect(entryOf(store.get(), HALVES.id).contract?.kept).toBe('offered');
    });

    it('sends team news to a player short of both, and offers no renewal', async () => {
      const { career, day } = decided(5, 4);
      const { store } = await build({ career, listings: [makeListing(HALVES)], cars: [TEST_CAR] });
      await store.advanceTo(day);
      const news = mailOf(store.get(), noticeId(HALVES.id, 0, 0));

      expect(news).toMatchObject({
        kind: 'notice', arrived: day, notice: { team: 'indie', keep: 3, standing: { place: 5, mate: 4, kept: false } },
      });
      expect(news?.deadline).toBeUndefined();
      expect(entryOf(store.get(), HALVES.id).contract?.kept).toBe('released');
      expect(mailOf(store.get(), offerId(HALVES.id, 0, 1))?.offers?.some((one) => one.renews)).toBeFalsy();
    });

    // Guards a fix: a run still under way that the player had raced none of
    // yet let them go on an empty table.
    it('keeps on a player not yet raced in a run still under way', async () => {
      const { career, day } = decided(null);
      const entry = career.seasons[0].entries[0];
      const running = {
        ...entry, events: [makeEvent('one', addDays(day, 30))], standings: { classes: [], updatedAt: '' },
      };
      const { store } = await build({
        career: { ...career, seasons: [{ ...career.seasons[0], entries: [running] }] },
        listings: [makeListing(HALVES)],
        cars: [TEST_CAR],
      });
      await store.advanceTo(day);

      expect(entryOf(store.get(), HALVES.id).contract?.kept).toBe('offered');
    });

    // Guards a fix: a renewal went out for a class the ladder no longer opened
    // to the player.
    it('offers no renewal in a class no longer open to the player', async () => {
      const { career, day } = decided(1, 6, {
        level: {
          [Discipline.SINGLE_SEATER]: 5, [Discipline.SPORTSCAR]: 5, [Discipline.TOURING]: 5, [Discipline.ROAD]: 5,
        },
      });
      const { store } = await build({ career, listings: [makeListing(HALVES)], cars: [TEST_CAR] });
      await store.advanceTo(day);

      expect(entryOf(store.get(), HALVES.id).contract?.kept).toBeUndefined();
    });
  });

  describe('buySeat', () => {
    describe('with a sponsor backing a seat', () => {
      const backed = (money = 100_000): Career => makeCareer({
        ...careerWith({}), money, sponsors: [sponsorDeal({ perks: [{ kind: 'seatBacking', share: 50 }] })],
      });

      it('has the sponsor pay its share, the career the rest, and the contract says so', async () => {
        const { store } = await build({ career: backed(), listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
        await store.buySeat({
          series: CUP.id, entry: 'main', team: 'priv', backed: true,
        });
        const career = store.get();
        const amount = entryOf(career).contract?.amount ?? 0;
        const half = Math.round(amount / 2);

        expect(entryOf(career).contract?.backed).toEqual({ deal: 'sponsor:test-cup/zero@0.0', amount: half });
        expect(career?.money).toBe(100_000 - amount + half);
        expect(career?.ledger).toContainEqual(expect.objectContaining({
          kind: 'sponsor', amount: half, series: CUP.id, sponsor: expect.objectContaining({ perk: 'seatBacking' }),
        }));
      });

      it('spends nothing of it unasked', async () => {
        const { store } = await build({ career: backed(), listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
        await store.buySeat({ series: CUP.id, entry: 'main', team: 'priv' });

        expect(entryOf(store.get()).contract?.backed).toBeUndefined();
        expect(store.get()?.ledger.filter((line) => line.kind === 'sponsor')).toEqual([]);
      });

      it('refuses to be asked with no sponsor who can', async () => {
        const { store } = await build({ career: careerWith({}), listings: [makeListing(TEAMED)], cars: [TEST_CAR] });

        await expect(store.buySeat({
          series: CUP.id, entry: 'main', team: 'priv', backed: true,
        })).rejects.toMatchObject({ code: 'sponsor.backing.none' });
      });
    });

    it('signs a privateer\'s seat at once, through a mail written already accepted', async () => {
      const { store } = await build({ career: careerWith({}), listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
      await store.buySeat({ series: CUP.id, entry: 'main', team: 'priv' });
      const career = store.get();
      const { contract } = entryOf(career);

      expect(contract).toMatchObject({
        team: 'priv', pay: 'seat', feeCover: 1, prizeShare: 100, bought: true, offer: seatId(CUP.id, 0, 0),
      });
      expect(contract?.keep).toBeUndefined();
      expect(mailOf(career, seatId(CUP.id, 0, 0))).toMatchObject({ opened: true, reply: { answer: 'accepted' } });
      expect(career?.ledger).toEqual([expect.objectContaining({ kind: 'seat', amount: -(contract?.amount ?? 0) })]);
      expect(career?.money).toBe(100_000 - (contract?.amount ?? 0));
    });

    it('turns down the offers for the edition still waiting', async () => {
      const { store } = await build({
        career: offered([seatOffer()]), listings: [makeListing(TEAMED)], cars: [TEST_CAR],
      });
      await store.buySeat({ series: CUP.id, entry: 'main', team: 'priv' });

      expect(mailOf(store.get(), OFFER_MAIL)?.reply?.answer).toBe('declined');
    });

    it('refuses a team that sells no seat', async () => {
      const { store } = await build({ career: careerWith({}), listings: [makeListing(TEAMED)], cars: [TEST_CAR] });

      await expect(store.buySeat({ series: CUP.id, entry: 'main', team: 'works' }))
        .rejects.toMatchObject({ code: 'contract.sale.none' });
      expect(store.get()?.seasons[0].entries).toEqual([]);
    });

    it('refuses a seat the career cannot pay for', async () => {
      const { store } = await build({
        career: { ...careerWith({}), money: 100 }, listings: [makeListing(TEAMED)], cars: [TEST_CAR],
      });

      await expect(store.buySeat({ series: CUP.id, entry: 'main', team: 'priv' }))
        .rejects.toMatchObject({ code: 'contract.short' });
    });

    // Guards a fix: buying again after terminating reused the mail's id, and
    // with it the ledger line's key.
    it('writes a seat bought again in the same run under a mail and a ledger line of its own', async () => {
      const { store } = await build({ career: careerWith({}), listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
      await store.buySeat({ series: CUP.id, entry: 'main', team: 'priv' });
      await store.withdraw({ series: CUP.id, entry: 'main' });
      await store.buySeat({ series: CUP.id, entry: 'main', team: 'priv' });
      const keys = store.get()?.ledger.map((line) => line.key) ?? [];

      // Only the seats bought: the team's welcome and the season's market are mail of their own.
      expect(store.get()?.inbox.filter((mail) => mail.kind === 'offer').map((mail) => mail.id))
        .toEqual([seatId(CUP.id, 0, 0), `${seatId(CUP.id, 0, 0)}#2`]);
      expect(new Set(keys).size).toBe(keys.length);
    });
  });

  describe('sending invitations', () => {
    it("sends one as its day comes, at the chance the player's best rung in it gives", async () => {
      const { store } = await build({ career: topRung(drawnHistoric(), '2027-01-06') });

      expect(store.get()?.inbox).toEqual([{
        id: H1_INVITE,
        kind: 'invitation',
        season: 0,
        arrived: '2027-01-06',
        opened: false,
        deadline: '2027-02-03',
        invitation: {
          series: 'h1', raceId: H1_RACE, entry: 'main', seat: expect.stringMatching(/^seat-/), car: { model: 'test_car' },
        },
      }]);
      expect(drawOn(store.get())?.invitation).toEqual({
        on: '2027-01-06', outcome: 'invited', discipline: Discipline.ROAD, rung: 1, chance: 100,
      });
    });

    it('sends nothing before its day, and sends it once the clock reaches it', async () => {
      const { store } = await build({ career: topRung() });

      expect(store.get()?.inbox).toEqual([]);
      expect(drawOn(store.get())?.invitation).toBeUndefined();

      await store.advanceTo('2027-01-08');

      expect(store.get()?.inbox.map((one) => [one.id, one.arrived])).toEqual([[H1_INVITE, '2027-01-06']]);
    });

    it('never sends one twice', async () => {
      const { store } = await build({ career: topRung(drawnHistoric(), '2027-01-06') });
      await store.advanceTo('2027-01-08');

      expect(store.get()?.inbox).toHaveLength(1);
    });

    it('draws for none once the player has entered at their own cost', async () => {
      const { store } = await build({ career: topRung() });
      await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });
      await store.advanceTo('2027-01-08');

      expect(store.get()?.inbox).toEqual([]);
      expect(drawOn(store.get())?.invitation).toEqual({ on: '2027-01-06', outcome: 'entered' });
    });

    it('invites nobody to an event the clock has already passed', async () => {
      const { store } = await build({ career: topRung(drawnHistoric(), '2027-02-10') });

      expect(store.get()?.inbox).toEqual([]);
      expect(drawOn(store.get())?.invitation).toEqual({ on: '2027-01-06', outcome: 'uninvited' });
    });

    it('invites nobody to an event no class of which has a car installed', async () => {
      const event = drawnHistoric().championship;
      const { store } = await build({
        career: topRung(drawnHistoric(), '2027-01-06'),
        historic: [makeListing(event, {
          availability: makeAvailability(event, {
            entries: [{
              entry: 'main', eligible: [], missing: [], enough: false,
            }],
          }),
        })],
      });

      expect(store.get()?.inbox).toEqual([]);
      expect(drawOn(store.get())?.invitation).toEqual({ on: '2027-01-06', outcome: 'uninvited' });
    });
  });

  describe('answer', () => {
    it('enters the event in the seat offered, at no fee, on accepting', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'accepted' });
      const entry = entryOf(store.get(), 'h1');

      expect(entry).toMatchObject({
        historic: true, edition: 0, entry: 'main', playerSeat: 'seat-1',
      });
      // No source is what says it came with an invitation, costing neither
      // fee nor rent.
      expect(entry.car).toEqual({ model: 'test_car' });
      expect(entry.events).toEqual([{
        round: 'only', raceId: H1_RACE, date: '2027-02-03', status: 'scheduled', sessions: [],
      }]);
      // The seat offered moves to where every lowering takes the player's from.
      expect(entry.championship.entries[0].seats.map((one) => one.id)).toEqual(['seat-2', 'seat-1']);
      expect(mailOf(store.get())).toMatchObject({ opened: true, reply: { answer: 'accepted', on: '2027-01-10' } });
    });

    it('turns an invitation down, leaving the event to the field', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'declined' });

      expect(store.get()?.seasons[0].entries).toEqual([]);
      expect(mailOf(store.get())).toMatchObject({ opened: true, reply: { answer: 'declined', on: '2027-01-10' } });
    });

    it('takes the player back out of an event accepted before it has begun', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'accepted' });
      await store.answer({ mail: H1_INVITE, answer: 'declined' });

      expect(store.get()?.seasons[0].entries).toEqual([]);
      expect(drawOn(store.get())).toBeDefined();
      expect(mailOf(store.get())?.reply?.answer).toBe('declined');
    });

    it('refuses to take the player out of an event accepted once a session of it has run', async () => {
      const draw = drawnHistoric({ invitation: { on: '2027-01-06', outcome: 'invited' } });
      const career = makeCareer({
        ...careerWith({
          historicEvents: [draw],
          entries: [makeEntry({
            series: 'h1',
            championship: draw.championship,
            historic: true,
            playerSeat: 'seat-1',
            events: [makeEvent('only', '2027-02-03', { raceId: H1_RACE, sessions: [record(0)] })],
          })],
        }, '2027-02-03'),
        inbox: [invitationTo(draw, { opened: true, reply: { answer: 'accepted', on: '2027-01-10' } })],
      });
      const { store } = await build({ career });

      await expect(store.answer({ mail: H1_INVITE, answer: 'declined' }))
        .rejects.toMatchObject({ code: 'historic.started' });
      expect(entryOf(store.get(), 'h1').events[0].sessions).toHaveLength(1);
    });

    it('refuses to accept an invitation twice', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'accepted' });

      await expect(store.answer({ mail: H1_INVITE, answer: 'accepted' }))
        .rejects.toMatchObject({ code: 'mail.closed' });
      expect(store.get()?.seasons[0].entries).toHaveLength(1);
    });

    it('refuses to decline an invitation already declined', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'declined' });

      await expect(store.answer({ mail: H1_INVITE, answer: 'declined' }))
        .rejects.toMatchObject({ code: 'mail.closed' });
    });

    it('refuses an invitation left unanswered past its event', async () => {
      const { store } = await build({ career: invited('2027-02-10') });

      await expect(store.answer({ mail: H1_INVITE, answer: 'accepted' }))
        .rejects.toMatchObject({ code: 'mail.closed' });
      expect(store.get()?.seasons[0].entries).toEqual([]);
    });

    it('refuses a mail the inbox does not hold', async () => {
      const { store } = await build({ career: invited() });

      await expect(store.answer({ mail: 'invite:nowhere', answer: 'accepted' }))
        .rejects.toMatchObject({ code: 'mail.notFound' });
    });

    describe('a seat offer', () => {
      it("signs the offer picked, entering the edition in its team's seat and car", async () => {
        const { store } = await build({ career: offered([PAID_SEAT, seatOffer()]), listings: [makeListing(TEAMED)] });
        await store.answer({ mail: OFFER_MAIL, answer: 'accepted', offer: { entry: 'main', team: 'indie' } });
        const entry = entryOf(store.get());

        expect(entry).toMatchObject({
          entry: 'main',
          playerSeat: 'indie-2',
          // No source: the team's car, neither rented nor owned.
          car: { model: 'test_car' },
          contract: {
            ...INDIE_TERMS, offer: OFFER_MAIL, signed: '2027-01-05',
          },
        });
        expect(entry.championship.entries[0].seats.at(-1)?.id).toBe('indie-2');
        expect(mailOf(store.get(), OFFER_MAIL)).toMatchObject({
          opened: true, reply: { answer: 'accepted', on: '2027-01-05', offer: { entry: 'main', team: 'indie' } },
        });
        expect(store.get()?.ledger).toEqual([]);
      });

      describe('with a sponsor backing a seat', () => {
        const deal = sponsorDeal({ perks: [{ kind: 'seatBacking', share: 50 }] });
        const holding = (money = 100_000): Career => makeCareer({ ...offered([PAID_SEAT], money), sponsors: [deal] });

        it('has the sponsor pay its share of a paid seat when asked', async () => {
          const { store } = await build({ career: holding(), listings: [makeListing(TEAMED)] });
          await store.answer({ mail: OFFER_MAIL, answer: 'accepted', backed: true });

          expect(entryOf(store.get()).contract?.backed).toEqual({ deal: deal.id, amount: 1_500 });
          expect(store.get()?.money).toBe(98_500);
          expect(store.get()?.ledger).toContainEqual(expect.objectContaining({
            key: `sponsor:${deal.id}:seat:${OFFER_MAIL}`, kind: 'sponsor', amount: 1_500,
          }));
        });

        it('opens a seat the career could afford only with it', async () => {
          const { store } = await build({ career: holding(2_000), listings: [makeListing(TEAMED)] });

          await store.answer({ mail: OFFER_MAIL, answer: 'accepted', backed: true });

          expect(store.get()?.money).toBe(500);
        });

        it('still refuses that seat unasked', async () => {
          const { store } = await build({ career: holding(2_000), listings: [makeListing(TEAMED)] });

          await expect(store.answer({ mail: OFFER_MAIL, answer: 'accepted' }))
            .rejects.toMatchObject({ code: 'contract.short' });
        });

        it('refuses to spend it on a seat that costs nothing', async () => {
          const career = makeCareer({ ...offered([seatOffer()]), sponsors: [deal] });
          const { store } = await build({ career, listings: [makeListing(TEAMED)] });

          await expect(store.answer({ mail: OFFER_MAIL, answer: 'accepted', backed: true }))
            .rejects.toMatchObject({ code: 'sponsor.backing.none' });
        });
      });

      it('takes the price of a paid seat as it is signed', async () => {
        const { store } = await build({ career: offered([PAID_SEAT]), listings: [makeListing(TEAMED)] });
        await store.answer({ mail: OFFER_MAIL, answer: 'accepted' });

        expect(store.get()?.ledger).toEqual([expect.objectContaining({
          key: `seat:${OFFER_MAIL}`, kind: 'seat', amount: -3_000, team: 'Privateer Racing',
        })]);
        expect(store.get()?.money).toBe(97_000);
      });

      it('refuses a paid seat the career cannot pay for', async () => {
        const { store } = await build({ career: offered([PAID_SEAT], 1_000), listings: [makeListing(TEAMED)] });

        await expect(store.answer({ mail: OFFER_MAIL, answer: 'accepted' }))
          .rejects.toMatchObject({ code: 'contract.short' });
        expect(store.get()?.seasons[0].entries).toEqual([]);
      });

      it('refuses to accept one of several offers without saying which', async () => {
        const { store } = await build({ career: offered([PAID_SEAT, seatOffer()]), listings: [makeListing(TEAMED)] });

        await expect(store.answer({ mail: OFFER_MAIL, answer: 'accepted' }))
          .rejects.toMatchObject({ code: 'mail.notFound' });
      });

      it('refuses a seat the championship no longer fields for the team', async () => {
        const { store } = await build({ career: offered([seatOffer({ seat: 'works-2' })]), listings: [makeListing(TEAMED)] });

        await expect(store.answer({ mail: OFFER_MAIL, answer: 'accepted' }))
          .rejects.toMatchObject({ code: 'contract.gone' });
      });

      it('turns every offer down, entering nothing', async () => {
        const { store } = await build({ career: offered([PAID_SEAT, seatOffer()]), listings: [makeListing(TEAMED)] });
        await store.answer({ mail: OFFER_MAIL, answer: 'declined' });

        expect(store.get()?.seasons[0].entries).toEqual([]);
        expect(mailOf(store.get(), OFFER_MAIL)).toMatchObject({
          opened: true, reply: { answer: 'declined', on: '2027-01-05' },
        });
      });

      it('refuses to answer offers that have lapsed', async () => {
        const career = offered([seatOffer()], 100_000, { deadline: '2027-01-02' });
        const { store } = await build({ career, listings: [makeListing(TEAMED)] });

        await expect(store.answer({ mail: OFFER_MAIL, answer: 'accepted' }))
          .rejects.toMatchObject({ code: 'contract.closed' });
        await expect(store.answer({ mail: OFFER_MAIL, answer: 'declined' }))
          .rejects.toMatchObject({ code: 'contract.closed' });
      });
    });

    describe('a sponsor\'s offer', () => {
      it('signs the deal on accepting, paying its signing bonus', async () => {
        const { store } = await build({ career: makeCareer({ ...careerWith({}), inbox: [sponsorMail()] }) });
        await store.answer({ mail: SPONSOR_MAIL, answer: 'accepted' });

        expect(store.get()?.sponsors).toEqual([expect.objectContaining({
          id: SPONSOR_MAIL, signed: '2027-01-01', until: '2028-01-01',
        })]);
        expect(store.get()?.money).toBe(102_000);
        expect(mailOf(store.get(), SPONSOR_MAIL)).toMatchObject({ reply: { answer: 'accepted', on: '2027-01-01' } });
      });

      it('turns an offer down while it is open, signing nothing', async () => {
        const { store } = await build({ career: makeCareer({ ...careerWith({}), inbox: [sponsorMail()] }) });
        await store.answer({ mail: SPONSOR_MAIL, answer: 'declined' });

        expect(store.get()?.sponsors).toEqual([]);
        expect(mailOf(store.get(), SPONSOR_MAIL)).toMatchObject({ reply: { answer: 'declined', on: '2027-01-01' } });
      });

      it('refuses an offer that has lapsed, either way', async () => {
        const career = makeCareer({ ...careerWith({}), inbox: [sponsorMail({ deadline: '2026-12-31' })] });
        const { store } = await build({ career });

        await expect(store.answer({ mail: SPONSOR_MAIL, answer: 'accepted' }))
          .rejects.toMatchObject({ code: 'sponsor.closed', params: { sponsor: 'Vantor Tyres' } });
        await expect(store.answer({ mail: SPONSOR_MAIL, answer: 'declined' }))
          .rejects.toMatchObject({ code: 'sponsor.closed' });
        expect(store.get()?.sponsors).toEqual([]);
      });
    });
  });

  describe('endSponsor', () => {
    // Signed on 1 July with 3,650 on signing, so 181 days of it are left.
    const signing = sponsorDeal({
      signed: '2026-07-01', until: '2027-07-01', perks: [{ kind: 'signing', amount: 3650 }],
    });

    it('ends a deal at once, repaying the share of its signing bonus its year has left', async () => {
      const { store } = await build({ career: makeCareer({ ...careerWith({}), sponsors: [signing] }) });
      await store.endSponsor(signing.id);

      expect(store.get()?.sponsors[0].ended).toEqual({ on: '2027-01-01', why: 'mine' });
      expect(store.get()?.money).toBe(98_190);
    });

    it('refuses a deal the career does not hold, or one already ended', async () => {
      const ended = sponsorDeal({ id: 'gone', ended: { on: '2026-12-15', why: 'mine' } });
      const { store } = await build({ career: makeCareer({ ...careerWith({}), sponsors: [ended] }) });

      await expect(store.endSponsor('nobody')).rejects.toMatchObject({ code: 'sponsor.notFound' });
      await expect(store.endSponsor('gone')).rejects.toMatchObject({ code: 'sponsor.notFound' });
    });

    it('refuses a repayment the career cannot afford, ending nothing', async () => {
      const career = makeCareer({ ...careerWith({}), money: 1_000, sponsors: [signing] });
      const { store } = await build({ career });

      await expect(store.endSponsor(signing.id))
        .rejects.toMatchObject({ code: 'sponsor.repay.short', params: { repay: 1_810, money: 1_000 } });
      expect(store.get()?.sponsors[0].ended).toBeUndefined();
      expect(store.get()?.money).toBe(1_000);
    });
  });

  describe('markMail', () => {
    it('marks a mail opened, and unread again', async () => {
      const { store } = await build({ career: invited() });
      await store.markMail({ mail: H1_INVITE, opened: true });

      expect(mailOf(store.get())?.opened).toBe(true);

      await store.markMail({ mail: H1_INVITE, opened: false });

      expect(mailOf(store.get())?.opened).toBe(false);
    });

    it('marks a mail important and back, leaving whether it is read alone', async () => {
      const { store } = await build({ career: invited() });
      const { opened } = mailOf(store.get()) ?? {};
      await store.markMail({ mail: H1_INVITE, important: true });

      expect(mailOf(store.get())).toMatchObject({ important: true, opened });

      await store.markMail({ mail: H1_INVITE, important: false });

      expect(mailOf(store.get())).not.toHaveProperty('important');
    });

    it('leaves a mail important when it is read or unread', async () => {
      const { store } = await build({ career: invited() });
      await store.markMail({ mail: H1_INVITE, important: true });
      await store.markMail({ mail: H1_INVITE, opened: true });
      await store.markMail({ mail: H1_INVITE, opened: false });

      expect(mailOf(store.get())).toMatchObject({ important: true, opened: false });
    });

    it('refuses a mail the inbox does not hold', async () => {
      const { store } = await build({ career: invited() });

      await expect(store.markMail({ mail: 'invite:nowhere', opened: true }))
        .rejects.toMatchObject({ code: 'mail.notFound' });
    });
  });

  describe('markAllRead', () => {
    it('opens every mail in the inbox', async () => {
      const draw = drawnHistoric({ invitation: { on: '2027-01-06', outcome: 'invited' } });
      const older = invitationTo({ ...draw, raceId: 'h0/only@0.0' }, { opened: true });
      const career = makeCareer({ ...topRung(draw, '2027-01-10'), inbox: [older, invitationTo(draw)] });
      const { store } = await build({ career });
      await store.markAllRead();

      expect(store.get()?.inbox.map((one) => [one.id, one.opened])).toEqual([
        ['invite:h0/only@0.0', true],
        [H1_INVITE, true],
      ]);
    });

    it('answers with the career as it was when nothing is unread', async () => {
      const { store } = await build({ career: invited() });
      await store.markAllRead();
      const before = store.get();

      expect(await store.markAllRead()).toBe(before);
    });
  });

  describe('strength', () => {
    /**
     * A career entered in the cup, its first round already run.
     * @returns The career
     */
    const entered = (): Career => careerWith({
      entries: [makeEntry({
        events: [makeEvent('one', '2027-01-01', { status: 'raced' }), makeEvent('two', '2027-06-06')],
      })],
    });

    it("keeps the player's step for the season", async () => {
      const { store } = await build({ career: entered() });
      await store.strength({ series: CUP.id, strength: 3 });

      expect(entryOf(store.get()).strength).toBe(3);
    });

    it("keeps the player's step for one round still to run", async () => {
      const { store } = await build({ career: entered() });
      await store.strength({ series: CUP.id, round: 'two', strength: -2 });

      expect(entryOf(store.get()).events[1].strength).toBe(-2);
    });

    it('leaves a round already run at what it raced at', async () => {
      const { store } = await build({ career: entered() });

      await expect(store.strength({ series: CUP.id, round: 'one', strength: 2 }))
        .rejects.toMatchObject({ code: 'career.event.closed' });
    });

    it('refuses a championship the career is not in', async () => {
      const { store } = await build({ career: careerWith({}) });

      await expect(store.strength({ series: CUP.id, strength: 2 }))
        .rejects.toMatchObject({ code: 'career.event.notEntered' });
    });
  });

  describe('rain', () => {
    /**
     * A career entered in the cup: one round raced, one part-way through, and
     * one still to come.
     * @returns The career
     */
    const entered = (): Career => careerWith({
      entries: [makeEntry({
        events: [
          makeEvent('one', '2027-01-01', { status: 'raced', sessions: [record(0)] }),
          makeEvent('two', '2027-03-07', { sessions: [record(0)] }),
          makeEvent('three', '2027-06-06'),
        ],
      })],
    });

    it('keeps whether the season allows rain', async () => {
      const { store } = await build({ career: entered() });
      await store.rain({ series: CUP.id, rain: false });

      expect(entryOf(store.get()).rain).toBe(false);
    });

    it('follows the championship again once the season says null', async () => {
      const { store } = await build({ career: entered() });
      await store.rain({ series: CUP.id, rain: false });
      await store.rain({ series: CUP.id, rain: null });

      expect(entryOf(store.get())).not.toHaveProperty('rain');
    });

    // Guards a fix: a round already begun followed the season's new say, and
    // its sessions still to run changed weather part-way.
    it('keeps a round already begun at the say it began under when the season changes', async () => {
      const { store } = await build({ career: entered() });
      await store.rain({ series: CUP.id, rain: false });

      expect(entryOf(store.get()).events.map((one) => one.rain)).toEqual([true, true, undefined]);
    });

    it("leaves a begun round's own say alone when the season changes", async () => {
      const { store } = await build({
        career: careerWith({
          entries: [makeEntry({ events: [makeEvent('two', '2027-03-07', { sessions: [record(0)], rain: false })] })],
        }),
      });
      await store.rain({ series: CUP.id, rain: true });

      expect(entryOf(store.get()).events[0].rain).toBe(false);
    });

    it('keeps whether one round still to run allows rain', async () => {
      const { store } = await build({ career: entered() });
      await store.rain({ series: CUP.id, round: 'three', rain: false });

      expect(entryOf(store.get()).events[2].rain).toBe(false);
    });

    it('refuses a round once a session of it has run', async () => {
      const { store } = await build({ career: entered() });

      await expect(store.rain({ series: CUP.id, round: 'two', rain: false }))
        .rejects.toMatchObject({ code: 'career.event.weatherSet' });
    });

    it('refuses a round already raced', async () => {
      const { store } = await build({ career: entered() });

      await expect(store.rain({ series: CUP.id, round: 'one', rain: false }))
        .rejects.toMatchObject({ code: 'career.event.closed' });
    });

    it('refuses a championship the career is not in', async () => {
      const { store } = await build({ career: careerWith({}) });

      await expect(store.rain({ series: CUP.id, rain: false }))
        .rejects.toMatchObject({ code: 'career.event.notEntered' });
    });
  });

  describe('clutch', () => {
    /**
     * A career entered in the cup: one round raced, one part-way through, and
     * one still to come.
     * @returns The career
     */
    const entered = (): Career => careerWith({
      entries: [makeEntry({
        events: [
          makeEvent('one', '2027-01-01', { status: 'raced', sessions: [record(0)] }),
          makeEvent('two', '2027-03-07', { sessions: [record(0)] }),
          makeEvent('three', '2027-06-06'),
        ],
      })],
    });

    it('keeps the choice for the season, and drops it to follow the car again', async () => {
      const { store } = await build({ career: entered() });
      await store.clutch({ series: CUP.id, clutch: 'pedals' });
      expect(entryOf(store.get()).clutch).toBe('pedals');

      await store.clutch({ series: CUP.id, clutch: null });
      expect(entryOf(store.get())).not.toHaveProperty('clutch');
    });

    it('keeps the choice for one round, one already begun included', async () => {
      const { store } = await build({ career: entered() });
      await store.clutch({ series: CUP.id, round: 'two', clutch: 'wheel' });

      expect(entryOf(store.get()).events.map((one) => one.clutch)).toEqual([undefined, 'wheel', undefined]);
    });

    it('refuses a round already raced', async () => {
      const { store } = await build({ career: entered() });

      await expect(store.clutch({ series: CUP.id, round: 'one', clutch: 'wheel' }))
        .rejects.toMatchObject({ code: 'career.event.closed' });
    });

    it('refuses a championship the career is not in', async () => {
      const { store } = await build({ career: careerWith({}) });

      await expect(store.clutch({ series: CUP.id, clutch: 'wheel' }))
        .rejects.toMatchObject({ code: 'career.event.notEntered' });
    });
  });

  describe('advanceTo', () => {
    describe('the weekly car sale', () => {
      const SOLD = ['one_car', 'two_car', 'three_car', 'test_car'];

      it('draws a new sale once the clock reaches another week, never naming a car the career owns', async () => {
        const { store } = await build({ career: garaged(), onSale: SOLD });
        const opened = store.get()?.sale;
        await store.advanceTo('2027-01-04');
        const sale = store.get()?.sale;

        expect(opened?.week).toBe('2026-12-28');
        expect(sale?.week).toBe('2027-01-04');
        expect([sale?.headline?.model, ...sale?.deals.map((deal) => deal.model) ?? []]).not.toContain('test_car');
      });

      it('keeps the sale drawn while the clock stays in its week', async () => {
        const { store } = await build({ career: careerWith({}), onSale: SOLD });
        const opened = store.get()?.sale;
        await store.advanceTo('2027-01-03');

        expect(store.get()?.sale).toEqual(opened);
      });
    });

    describe('moving sponsors on', () => {
      /**
       * A career that raced a round in March, holding a deal.
       * @param deal The deal
       * @returns The career
       */
      const holding = (deal: SponsorDeal): Career => makeCareer({
        ...careerWith({ entries: [makeEntry({ events: [drivenRound('2027-03-07')] })] }, '2027-03-07'),
        sponsors: [deal],
      });

      it('brings the car and pays the bonus the day a goal is met', async () => {
        const { store } = await build({ career: holding(REWARD_DEAL), cars: [TEST_CAR], prices: PRICES });
        await store.advanceTo('2027-03-08');

        expect(store.get()?.sponsors[0].goalMet).toBe('2027-03-07');
        expect(store.get()?.garage).toEqual([{
          model: 'test_car', skin: 'red', paid: 15_000, listed: 40_000, bought: '2027-03-07', reward: 'Halden Lubricants',
        }]);
        expect(store.get()?.ledger).toContainEqual(expect.objectContaining({
          kind: 'sponsorBonus', amount: 5_000, date: '2027-03-07',
        }));
      });

      it('pays what a car would sell for once the install no longer has it', async () => {
        const { store } = await build({ career: holding(REWARD_DEAL) });
        await store.advanceTo('2027-03-08');

        expect(store.get()?.garage).toEqual([]);
        expect(store.get()?.ledger).toContainEqual(expect.objectContaining({
          key: `sponsor:${REWARD_DEAL.id}:reward`, amount: 15_000,
        }));
      });

      // Guards a fix: the lookup threw with no install located, which failed
      // the whole move and lost it.
      it('still moves the clock with no install, the car coming in the livery the deal named', async () => {
        const { store } = await build({ career: holding(REWARD_DEAL), noInstall: true });
        await store.advanceTo('2027-03-08');

        expect(store.get()?.date).toBe('2027-03-08');
        expect(store.get()?.garage[0]).toMatchObject({ model: 'test_car', skin: 'red' });
      });

      it('asks for another year as a deal with its goal met runs out', async () => {
        const deal = sponsorDeal({ until: '2027-04-01' });
        const { store } = await build({ career: holding(deal) });
        await store.advanceTo('2027-04-02');

        expect(store.get()?.sponsors[0].ended).toEqual({ on: '2027-04-01', why: 'goalMet' });
        expect(store.get()?.inbox).toContainEqual(expect.objectContaining({
          id: sponsorRenewalId(deal.id), kind: 'sponsor', sponsor: expect.objectContaining({ renews: deal.id }),
        }));
      });

      it('sends news of a goal missed as a deal runs out', async () => {
        const deal = sponsorDeal({ until: '2027-04-01', goal: { kind: 'racesStarted', count: 5 } });
        const { store } = await build({ career: holding(deal) });
        await store.advanceTo('2027-04-02');

        const ids = store.get()?.inbox.map((one) => one.id);

        expect(store.get()?.sponsors[0].ended).toEqual({ on: '2027-04-01', why: 'goalMissed' });
        expect(ids).toContain(sponsorNewsId(deal.id));
        expect(ids).not.toContain(sponsorRenewalId(deal.id));
      });

      // Guards a fix: invitations and seat offers were drawn before a deal's
      // year was ended, so an expired perk still lifted what was stored for good.
      it('lifts no invitation with a deal whose year the move ran out', async () => {
        const draw = drawnHistoric({ date: '2027-03-03', invitations: '2027-02-01' });
        const lapsing = sponsorDeal({ until: '2027-01-20', perks: [{ kind: 'invitations' }] });
        const career = makeCareer({ ...careerWith({ historicEvents: [draw] }, '2027-01-10'), sponsors: [lapsing] });
        const { store } = await build({ career });
        await store.advanceTo('2027-02-02');

        expect(drawOn(store.get())?.invitation).toMatchObject({ chance: 40 });
      });

      it('lifts an invitation with a deal still running', async () => {
        const draw = drawnHistoric({ date: '2027-03-03', invitations: '2027-02-01' });
        const running = sponsorDeal({ perks: [{ kind: 'invitations' }] });
        const career = makeCareer({ ...careerWith({ historicEvents: [draw] }, '2027-01-10'), sponsors: [running] });
        const { store } = await build({ career });
        await store.advanceTo('2027-02-02');

        expect(drawOn(store.get())?.invitation).toMatchObject({ chance: 48 });
      });
    });

    // Guards a fix: a move past New Year left the closing year's unsent
    // invitations unsent for good, since only the current season sends.
    it('sends no one the closing year\'s invitations a confirmed move past New Year passes', async () => {
      const draw = drawnHistoric({ date: '2027-12-29', invitations: '2027-12-01' });
      const { store } = await build({ career: topRung(draw, '2027-11-01') });
      await store.advanceTo('2028-01-05', true);

      expect(store.get()?.seasons[0].historicEvents?.[0].invitation).toEqual({ on: '2027-12-01', outcome: 'uninvited' });
      expect(store.get()?.inbox.filter((mail) => mail.kind === 'invitation')).toEqual([]);
    });

    /**
     * A career entered in the cup, its rounds in March and June.
     * @param date Where the clock stands
     * @returns The career
     */
    const entered = (date = '2027-01-01'): Career => careerWith({
      entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
    }, date);

    it("refuses to move a standalone championship's clock", async () => {
      const { store } = await build({ closed: true });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      await expect(store.advanceTo('2030-02-01')).rejects.toMatchObject({ code: 'standalone.clock' });
    });

    it('refuses to move the clock backwards', async () => {
      const { store } = await build({ career: entered('2027-02-01') });

      await expect(store.advanceTo('2027-01-15')).rejects.toMatchObject({ code: 'career.date.backwards' });
    });

    it('refuses while a session is out at the game', async () => {
      const { store, race } = await build({ career: entered() });
      race.setProgress({ raceId: 'test-cup/one', completed: 0, inFlight: true });

      await expect(store.advanceTo('2027-02-01')).rejects.toMatchObject({ code: 'run.inFlight' });
    });

    it("stops at the career's next event rather than passing it unasked", async () => {
      const { store } = await build({ career: entered() });
      await store.advanceTo('2027-08-01');

      expect(store.get()?.date).toBe('2027-03-07');
      expect(entryOf(store.get()).events.map((event) => event.status)).toEqual(['scheduled', 'scheduled']);
    });

    it('goes all the way once confirmed, and the field races what it passed', async () => {
      const { store } = await build({ career: entered() });
      await store.advanceTo('2027-08-01', true);
      const { events } = entryOf(store.get());

      expect(store.get()?.date).toBe('2027-08-01');
      expect(events.map((event) => event.status)).toEqual(['missed', 'missed']);
      expect(events.every((event) => event.simulated)).toBe(true);
    });

    it('refuses to leave an event part-way through unasked', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { sessions: [record(0)] })] })],
      });
      const { store } = await build({ career });

      await expect(store.advanceTo('2027-02-01')).rejects.toMatchObject({ code: 'career.event.inProgress' });
    });

    it('autosaves as the new season opens', async () => {
      const { store } = await build({ career: entered('2027-12-20') });
      const files = memoryDisk();
      await store.advanceTo('2028-01-02', true);

      expect(JSON.parse(files.get(saveFile('autosave-1')) ?? '{}')).toMatchObject({
        kind: 'auto', date: '2028-01-02', moment: { kind: 'season', year: 2028 },
      });
    });

    it('takes no autosave for a move inside the season', async () => {
      const { store } = await build({ career: entered() });
      const files = memoryDisk();
      await store.advanceTo('2027-02-01');

      expect(files.has(saveFile('autosave-1'))).toBe(false);
    });

    it('closes the year on the way past New Year and opens the next one, drawn', async () => {
      const { store } = await build({
        career: entered('2027-12-20'),
        historic: ['h1', 'h2', 'h3', 'h4'].map(historicListing),
        careerSettings: { historicFrequency: 'quarterly' },
      });
      await store.advanceTo('2028-01-02', true);
      const seasons = store.get()?.seasons ?? [];

      expect(seasons.map((season) => season.startDate)).toEqual(['2027-01-01', '2028-01-01']);
      expect(seasons[1].historicDrawn).toBe(true);
      // A confirmed move draws nothing behind where it lands.
      expect(seasons[1].entries.every((one) => one.events[0].date >= '2028-01-02')).toBe(true);
    });

    it('drops a level the year closed under, rung by rung, and keeps every other', async () => {
      const career = entered('2027-12-20');
      const road = dropRating(3) ?? 0;
      const { store } = await build({
        career: {
          ...career,
          level: { ...career.level, [Discipline.ROAD]: 3, [Discipline.SPORTSCAR]: 3 },
          // Road ends the year a point under what tier 3 is kept at, sportscar on it.
          rating: { ...career.rating, [Discipline.ROAD]: road - 1, [Discipline.SPORTSCAR]: road },
        },
      });
      await store.advanceTo('2028-01-02', true);

      expect(store.get()?.level).toMatchObject({ [Discipline.ROAD]: 4, [Discipline.SPORTSCAR]: 3 });
      expect(store.get()?.rating.road).toBe(road - 1);
      expect(store.get()?.ratingLog).toEqual([expect.objectContaining({
        key: `drop:0:${Discipline.ROAD}`,
        kind: 'drop',
        date: '2027-12-31',
        season: 0,
        discipline: Discipline.ROAD,
        change: 0,
        tier: 4,
      })]);
    });

    it('drops nothing on a move inside the year', async () => {
      const career = entered();
      const { store } = await build({
        career: { ...career, level: { ...career.level, [Discipline.ROAD]: 3 } },
      });
      await store.advanceTo('2027-02-01');

      expect(store.get()?.level.road).toBe(3);
      expect(store.get()?.ratingLog).toEqual([]);
    });

    it('refuses to pass an invitation still to be answered unasked, and lets it lapse once confirmed', async () => {
      const { store } = await build({ career: invited() });

      await expect(store.advanceTo('2027-02-10')).rejects.toMatchObject({ code: 'career.event.earlierPending' });
      expect(store.get()?.date).toBe('2027-01-10');

      await store.advanceTo('2027-02-10', true);

      expect(store.get()?.date).toBe('2027-02-10');
      expect((await store.event({ series: 'h1', round: 'only' })).historic?.invitation.state).toBe('lapsed');
    });

    it('moves up to the day of an invitation still to be answered, which can still be answered on it', async () => {
      const { store } = await build({ career: invited() });
      await store.advanceTo('2027-02-03');

      expect(store.get()?.date).toBe('2027-02-03');
    });
  });

  describe('skips', () => {
    it('lists the rounds a move to a date would give up', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
      });
      const { store } = await build({ career });

      expect((await store.skips('2027-04-01')).map((one) => one.round)).toEqual(['one']);
    });

    it('lists an invitation a move would leave unanswered, among the rounds, by date', async () => {
      const career = invited();
      const { store } = await build({
        career: makeCareer({
          ...career,
          seasons: [{
            ...career.seasons[0],
            entries: [makeEntry({ events: [makeEvent('one', '2027-01-20'), makeEvent('two', '2027-03-07')] })],
          }],
        }),
      });

      expect((await store.skips('2027-04-01')).map((one) => [one.series, one.round, one.reason, one.historic]))
        .toEqual([
          [CUP.id, 'one', 'skipped', false],
          ['h1', 'only', 'unanswered', true],
          [CUP.id, 'two', 'skipped', false],
        ]);
    });

    it('lists nothing for an invitation already answered', async () => {
      const { store } = await build({ career: invited() });
      await store.answer({ mail: H1_INVITE, answer: 'declined' });

      expect(await store.skips('2027-04-01')).toEqual([]);
    });

    it('lists a round the install cannot race as unraceable, which no contract fines', async () => {
      const unraceable = makeListing(TEAMED, {
        availability: makeAvailability(TEAMED, {
          rounds: makeAvailability(TEAMED).rounds.map((one) => (one.round === 'two'
            ? { ...one, track: { key: 'track_two', id: 'track_two', layout: '' } as MissingTrack }
            : one)),
        }),
      });
      const career = contracted();
      const held = career.seasons[0].entries[0];
      const { store } = await build({
        career: {
          ...career,
          seasons: [{
            ...career.seasons[0],
            entries: [{ ...held, events: [makeEvent('one', '2027-03-07', { entryFee: 1_000 }), makeEvent('two', '2027-06-06', { entryFee: 1_000 })] }],
          }],
        },
        listings: [unraceable],
      });

      expect((await store.skips('2027-07-01')).map((one) => [one.round, one.reason, one.fine])).toEqual([
        ['one', 'skipped', 1_000],
        ['two', 'unraceable', null],
      ]);
    });

    // Changed with the pit box warnings: a round no contract fines was listed
    // as a plain skip, and now says why the install cannot race it as well.
    it('says why the install cannot race a round, fined or not', async () => {
      const shortfall = {
        needed: 30, available: 24, key: 'track_two', track: 'Track Two',
      };
      const short = makeListing(CUP, {
        availability: makeAvailability(CUP, {
          rounds: makeAvailability(CUP).rounds.map((one) => (one.round === 'two' ? { ...one, pitboxes: shortfall } : one)),
        }),
      });
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
      });
      const { store } = await build({ career, listings: [short] });

      expect((await store.skips('2027-07-01')).map((one) => [one.round, one.reason, one.fine, one.block])).toEqual([
        ['one', 'skipped', null, undefined],
        ['two', 'unraceable', null, { kind: 'pitboxes', ...shortfall }],
      ]);
    });
  });

  describe('roundCosts', () => {
    // The cup at 1,000 a round, its class racing the cup's car at 800 a round's
    // rent or a cheaper one at 200.
    const PRICED = makeChampionship({
      entryFee: 1_000,
      entries: [makeClassEntry({ eligibility: { kind: 'cars', cars: ['test_car', 'cheap_car'] } })],
    });
    const PRICED_LISTING = makeListing(PRICED, {
      availability: makeAvailability(PRICED, {
        entries: [{
          entry: 'main', eligible: ['test_car', 'cheap_car'], missing: [], enough: true,
        }],
      }),
    });
    const CARS = [TEST_CAR, makeCar('cheap_car')];
    const CAR_PRICES = { ...PRICES, cheap_car: 10_000 };

    it("prices a round of a class as its next round's fee and the cheapest rent the class allows", async () => {
      const { store } = await build({
        career: careerWith({}), listings: [PRICED_LISTING], cars: CARS, prices: CAR_PRICES,
      });

      expect(await store.roundCosts()).toEqual([{ series: PRICED.id, entry: 'main', cost: 1_200 }]);
    });

    it('charges nothing for the car when the garage holds one the class may race', async () => {
      const { store } = await build({
        career: garaged(), listings: [PRICED_LISTING], cars: CARS, prices: CAR_PRICES,
      });

      expect(await store.roundCosts()).toEqual([{ series: PRICED.id, entry: 'main', cost: 1_000 }]);
    });

    // Guards a fix: an unentered class was priced whole, so Can afford next round
    // hid a class the launch would have charged less for.
    it('takes what sponsors would take off the fee and the rent', async () => {
      const career = makeCareer({
        ...careerWith({}),
        sponsors: [sponsorDeal({
          slot: 'partner', perks: [{ kind: 'feeShare', share: 20 }, { kind: 'rentShare', share: 50 }],
        })],
      });
      const { store } = await build({
        career, listings: [PRICED_LISTING], cars: CARS, prices: CAR_PRICES,
      });

      expect(await store.roundCosts()).toEqual([{ series: PRICED.id, entry: 'main', cost: 900 }]);
    });

    it("prices a class that states a fee of its own at that fee over the championship's", async () => {
      const own = { ...PRICED, entries: [{ ...PRICED.entries[0], entryFee: 2_500 }] };
      const { store } = await build({
        career: careerWith({}), listings: [{ ...PRICED_LISTING, series: own }], cars: CARS, prices: CAR_PRICES,
      });

      expect(await store.roundCosts()).toEqual([{ series: PRICED.id, entry: 'main', cost: 2_700 }]);
    });

    it("prices every class of an edition the career is in at its next launch's fee and rent", async () => {
      const championship = makeChampionship({
        entryFee: 1_000,
        entries: [makeClassEntry(), makeClassEntry({ id: 'other' })],
      });
      const career = careerWith({
        entries: [makeEntry({
          championship,
          car: { model: 'test_car', source: 'rented' },
          events: [
            makeEvent('one', '2027-03-07', { status: 'raced', entryFee: 1_000 }),
            makeEvent('two', '2027-06-06', { entryFee: 3_000 }),
          ],
        })],
      });
      const { store } = await build({
        career, listings: [makeListing(championship)], cars: [TEST_CAR], prices: PRICES,
      });

      expect(await store.roundCosts()).toEqual([
        { series: championship.id, entry: 'main', cost: 3_800 },
        { series: championship.id, entry: 'other', cost: 3_800 },
      ]);
    });

    it('prices an edition the career is in in the car it races, at only what is still owed', async () => {
      const career = makeCareer({
        ...careerWith({
          entries: [makeEntry({
            championship: PRICED,
            car: { model: 'test_car', source: 'rented' },
            events: [makeEvent('one', '2027-03-07', { entryFee: 1_000 })],
          })],
        }),
        // The fee is paid already, so only the rent is still owed.
        ledger: [{
          key: 'fee:test-cup/one', kind: 'fee', date: '2027-01-01', amount: -1_000, season: 0,
        }],
      });
      const { store } = await build({
        career, listings: [PRICED_LISTING], cars: CARS, prices: CAR_PRICES,
      });

      expect(await store.roundCosts()).toEqual([{ series: PRICED.id, entry: 'main', cost: 800 }]);
    });

    it('lets the opening round stand for an edition with nothing left this season', async () => {
      const championship = { ...PRICED, rounds: [makeRound('one', { entryFee: 500 }), makeRound('two', { entryFee: 2_000 })] };
      const { store } = await build({
        career: careerWith({}, '2027-12-30'),
        listings: [{ ...PRICED_LISTING, series: championship }],
        cars: CARS,
        prices: CAR_PRICES,
      });

      expect(await store.roundCosts()).toEqual([{ series: PRICED.id, entry: 'main', cost: 700 }]);
    });

    it('leaves out a class nothing installed can enter, and a championship the install cannot race', async () => {
      const unraceable = makeChampionship({ id: 'unraceable' });
      const { store } = await build({
        career: careerWith({}),
        listings: [
          makeListing(CUP, {
            availability: makeAvailability(CUP, {
              entries: [{
                entry: 'main', eligible: [], missing: [], enough: false,
              }],
            }),
          }),
          makeListing(unraceable, { availability: makeAvailability(unraceable, { available: false }) }),
        ],
      });

      expect(await store.roundCosts()).toEqual([]);
    });

    it('prices nothing in a standalone championship, which has no money', async () => {
      const { store } = await build({ closed: true });
      await store.createChampionship(NEW_CHAMPIONSHIP);

      expect(await store.roundCosts()).toEqual([]);
    });
  });

  describe('skipping', () => {
    it('lists every round skipping one would lose, the round itself last', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
      });
      const { store } = await build({ career, listings: [UNRACEABLE_TWO] });

      expect((await store.skipping({ series: CUP.id, round: 'two' })).map((one) => [one.round, one.reason]))
        .toEqual([['one', 'skipped'], ['two', 'unraceable']]);
    });

    it('lists an invitation skipping one would leave unanswered, the round itself still last', async () => {
      const career = invited();
      const { store } = await build({
        career: makeCareer({
          ...career,
          seasons: [{
            ...career.seasons[0],
            entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
          }],
        }),
        listings: [UNRACEABLE_TWO],
      });

      expect((await store.skipping({ series: CUP.id, round: 'two' })).map((one) => [one.round, one.reason]))
        .toEqual([['only', 'unanswered'], ['one', 'skipped'], ['two', 'unraceable']]);
    });
  });

  describe('skip', () => {
    /**
     * A career entered in the cup, its rounds in March and June.
     * @returns The career
     */
    const entered = (): Career => careerWith({
      entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
    });

    it("moves the clock to the round's day, and the field races it and every round lost with it", async () => {
      const { store } = await build({ career: entered(), listings: [UNRACEABLE_TWO] });
      await store.skip({ series: CUP.id, round: 'two' });
      const { events } = entryOf(store.get());

      expect(store.get()?.date).toBe('2027-06-06');
      expect(events.map((event) => event.status)).toEqual(['missed', 'missed']);
      expect(events.every((event) => event.simulated)).toBe(true);
    });

    it("skips a round the player's own car can no longer race, though the round races without it", async () => {
      const career = careerWith({
        entries: [makeEntry({
          car: { model: 'gone_car' },
          events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')],
        })],
      });
      const { store } = await build({ career });
      await store.skip({ series: CUP.id, round: 'one' });

      expect(entryOf(store.get()).events.map((event) => event.status)).toEqual(['missed', 'scheduled']);
    });

    it('refuses a round the install can race', async () => {
      const { store } = await build({ career: entered() });

      await expect(store.skip({ series: CUP.id, round: 'two' }))
        .rejects.toMatchObject({ code: 'career.skip.raceable' });
      expect(store.get()?.date).toBe('2027-01-01');
    });

    it('refuses a round already behind it', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06', { status: 'missed' })] })],
      });
      const { store } = await build({ career, listings: [UNRACEABLE_TWO] });

      await expect(store.skip({ series: CUP.id, round: 'two' }))
        .rejects.toMatchObject({ code: 'career.event.closed' });
    });

    it('refuses while a session is out at the game', async () => {
      const { store, race } = await build({ career: entered(), listings: [UNRACEABLE_TWO] });
      race.setProgress({ raceId: 'test-cup/one', completed: 0, inFlight: true });

      await expect(store.skip({ series: CUP.id, round: 'two' })).rejects.toMatchObject({ code: 'run.inFlight' });
    });

    it('refuses a round of a championship the career is not in', async () => {
      const { store } = await build({ career: careerWith({}), listings: [UNRACEABLE_TWO] });

      await expect(store.skip({ series: CUP.id, round: 'two' }))
        .rejects.toMatchObject({ code: 'career.event.notEntered' });
    });

    it("finishes a standalone championship whose last rounds can't be raced", async () => {
      const { store } = await build({ closed: true, listings: [UNRACEABLE_TWO] });
      await store.createChampionship(NEW_CHAMPIONSHIP);
      const last = entryOf(store.get()).events[1].date;
      await store.skip({ series: CUP.id, round: 'two' });
      const career = store.get();

      expect(career?.date).toBe(last);
      expect(career && standaloneStanding(career)?.over).toBe(true);
    });
  });

  describe('event', () => {
    it('reads a round the career is in as entered, in its own seat', async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-03-07')] })] });
      const { store } = await build({ career });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view).toMatchObject({
        series: CUP.id, round: 'one', date: '2027-03-07', entered: { entry: 'main' }, historic: null,
      });
    });

    it("says whether the round may race in the wet, and what decides it", async () => {
      const career = careerWith({
        entries: [makeEntry({ rain: false, events: [makeEvent('one', '2027-03-07', { rain: true })] })],
      });
      const { store } = await build({ career });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.rain).toEqual({
        allowed: true, own: true, season: false, editable: true,
      });
    });

    it('says which clutch the round asks for and what it follows, until it has been raced', async () => {
      const career = careerWith({
        entries: [makeEntry({
          clutch: 'wheel',
          events: [
            makeEvent('one', '2027-01-01', { status: 'raced', sessions: [record(0)] }),
            makeEvent('two', '2027-03-07', { clutch: 'auto' }),
          ],
        })],
      });
      const { store } = await build({ career });

      expect((await store.event({ series: CUP.id, round: 'two' })).clutch).toEqual({ own: 'auto', season: 'wheel' });
      expect((await store.event({ series: CUP.id, round: 'one' })).clutch).toBeNull();
    });

    it('stops the say on rain changing once a session of the round has run', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07', { sessions: [record(0)] })] })],
      });
      const { store } = await build({ career });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.rain).toEqual({
        allowed: true, own: null, season: true, editable: false,
      });
    });

    it("says a round the player's own car can no longer race cannot be raced, which is what offers its skip", async () => {
      const career = careerWith({
        entries: [makeEntry({ car: { model: 'gone_car' }, events: [makeEvent('one', '2027-03-07')] })],
      });
      const { store } = await build({ career });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.blocked?.code).toBe('series.round.unavailable');
      expect(view.sessions).toEqual([]);
    });

    it('says what sponsors take off the fee and the rent', async () => {
      const career = makeCareer({
        ...careerWith({
          entries: [makeEntry({
            car: { model: 'test_car', source: 'rented' },
            events: [makeEvent('one', '2027-03-07', { entryFee: 1500 })],
          })],
        }),
        sponsors: [sponsorDeal({
          slot: 'partner', perks: [{ kind: 'feeShare', share: 20 }, { kind: 'rentShare', share: 25 }],
        })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      const { money } = await store.event({ series: CUP.id, round: 'one' });

      expect(money?.feeOff).toEqual([{ sponsor: 'Halden Lubricants', amount: 300, share: 20 }]);
      expect(money?.rentOff).toEqual([{ sponsor: 'Halden Lubricants', amount: 200, share: 25 }]);
    });

    it('says who can pay part of a seat in each class', async () => {
      const career = makeCareer({
        ...careerWith({}), sponsors: [sponsorDeal({ perks: [{ kind: 'seatBacking', share: 50 }] })],
      });
      const { store } = await build({ career, listings: [makeListing(TEAMED)], cars: [TEST_CAR] });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.classes[0].seatBacker).toEqual({ sponsor: 'Halden Lubricants', share: 50 });
    });

    it('says what the round costs and what the career holds', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07', { entryFee: 1500 })] })],
      });
      const { store } = await build({ career });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.money).toEqual({
        fee: 1500,
        paid: false,
        sponsor: null,
        feeOff: [],
        rentOff: [],
        rent: null,
        rentPaid: false,
        balance: 100_000,
        contract: null,
      });
      expect(view.blocked).toBeNull();
    });

    it('refuses a round the career cannot pay to enter', async () => {
      const career = makeCareer({
        ...careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-03-07', { entryFee: 1500 })] })] }),
        money: 1000,
      });
      const { store } = await build({ career });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.blocked).toMatchObject({ code: 'career.money.short', params: { fee: 1500, money: 1000 } });
    });

    it('says what a round of a rented car rents for', async () => {
      const career = careerWith({
        entries: [makeEntry({
          car: { model: 'test_car', source: 'rented' }, events: [makeEvent('one', '2027-03-07')],
        })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      expect((await store.event({ series: CUP.id, round: 'one' })).money).toMatchObject({ rent: 800, rentPaid: false });
    });

    it('says an owned car rents for nothing', async () => {
      const career = garaged([makeEntry({
        car: { model: 'test_car', skin: 'blue', source: 'owned' }, events: [makeEvent('one', '2027-03-07')],
      })]);
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      expect((await store.event({ series: CUP.id, round: 'one' })).money?.rent).toBeNull();
    });

    it('counts the rent beside the fee in what the career cannot pay', async () => {
      const career = makeCareer({
        ...careerWith({
          entries: [makeEntry({
            car: { model: 'test_car', source: 'rented' },
            events: [makeEvent('one', '2027-03-07', { entryFee: 1500 })],
          })],
        }),
        money: 2000,
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.blocked).toMatchObject({ code: 'career.money.short', params: { fee: 2300, money: 2000 } });
    });

    it('offers the cars of the round entering would start from', async () => {
      const availability = makeAvailability(CUP);
      const { store } = await build({
        career: careerWith({}),
        listings: [makeListing(CUP, {
          availability: {
            ...availability,
            rounds: availability.rounds.map((one) => (one.round === 'one' ? {
              ...one, entries: [{ entry: 'main', eligible: ['other_car'], missing: [], enough: true }],
            } : one)),
          },
        })],
      });
      const view = await store.event({ series: CUP.id, round: 'two' });

      expect(view.classes[0].cars).toEqual(['other_car']);
    });

    it("shows a round's prize at the career's progression speed", async () => {
      const championship = makeChampionship({
        prizes: { positions: [1000] }, entries: [makeClassEntry({ seats: FULL_GRID })],
      });
      const career = careerWith({
        entries: [makeEntry({ championship, events: [makeEvent('one', '2027-03-07')] })],
      });
      const { store } = await build({ career, careerSettings: { prizeSpeed: 1.5 } });

      expect((await store.event({ series: CUP.id, round: 'one' })).prize).toBe(1500);
    });

    it('says a round of a championship the career is not in has to be entered first', async () => {
      const { store } = await build({ career: careerWith({}) });
      const view = await store.event({ series: CUP.id, round: 'one' });

      expect(view.entered).toBeNull();
      expect(view.blocked?.code).toBe('career.event.notEntered');
      expect(view.money).toBeNull();
    });

    it("reads a historic event off the season's own copy, with the seat it invited the player to", async () => {
      const event = historicListing('h1').series;
      const career = careerWith({
        historicEvents: [drawnHistoric()],
        entries: [makeEntry({
          series: 'h1', championship: event, historic: true, events: [makeEvent('only', '2027-02-03')],
        })],
      });
      const { store } = await build({ career });
      const view = await store.event({ series: 'h1', round: 'only' });

      expect(view.historic).toMatchObject({ seat: 'seat-2', event: { id: 'h1' } });
    });

    describe('a historic event the season drew', () => {
      it('shows an invitation still to be answered in the seat it offers, launching it for nothing', async () => {
        const { store } = await build({ career: invited() });
        const view = await store.event({ series: 'h1', round: 'only' });

        expect(view).toMatchObject({ series: 'h1', round: 'only', date: '2027-02-03' });
        expect(view.historic).toMatchObject({
          seat: 'seat-1',
          invitation: {
            state: 'awaiting',
            mail: H1_INVITE,
            chance: 100,
            rung: 1,
            discipline: Discipline.ROAD,
            offer: { entry: 'main', seat: 'seat-1', car: { model: 'test_car' } },
            answered: null,
          },
        });
        expect(view.blocked).toBeNull();
        expect(view.money).toEqual({
          fee: null,
          paid: false,
          sponsor: null,
          feeOff: [],
          rentOff: [],
          rent: null,
          rentPaid: false,
          balance: 100_000,
          contract: null,
        });
      });

      it("says its invitations are still to go out, at the chance the career's rung gives now", async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });
        const view = await store.event({ series: 'h1', round: 'only' });

        expect(view.historic?.invitation).toMatchObject({
          state: 'pending', invitations: '2027-01-06', chance: 40, rung: 4, mail: null, offer: null,
        });
        expect(view.historic?.seat).toBeNull();
        expect(view.blocked?.code).toBe('career.event.notEntered');
      });

      it('says none came', async () => {
        const draw = drawnHistoric({
          invitation: {
            on: '2027-01-06', outcome: 'uninvited', discipline: Discipline.ROAD, rung: 4, chance: 40,
          },
        });
        const { store } = await build({ career: careerWith({ historicEvents: [draw] }, '2027-01-10') });

        expect((await store.event({ series: 'h1', round: 'only' })).historic?.invitation)
          .toMatchObject({ state: 'uninvited', chance: 40 });
      });

      it('reads one entered at its own cost off its entry, with what it charges', async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car' } });
        const view = await store.event({ series: 'h1', round: 'only' });

        expect(view.historic).toMatchObject({ seat: 'seat-2', invitation: { state: 'entered' } });
        expect(view.money?.fee).toBe(2_500);
      });

      it("offers every class whatever the career's level, with what entering it costs from there", async () => {
        const draw = drawnHistoric();
        const top = {
          ...draw.championship,
          entries: [makeClassEntry({ ladder: { discipline: Discipline.SINGLE_SEATER, tier: 1 }, entryFee: 2_500 })],
        };
        const { store } = await build({ career: careerWith({ historicEvents: [{ ...draw, championship: top }] }) });
        const view = await store.event({ series: 'h1', round: 'only' });

        expect(view.classes).toEqual([expect.objectContaining({ id: 'main', eligible: true, fee: 300 })]);
      });
    });
  });

  describe('results', () => {
    it("reads an entered championship's season off the career", async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-03-07')] })] });
      const { store } = await build({ career });
      const results = await store.results({ series: CUP.id });

      expect(results).toMatchObject({ playerSeat: 'seat-2', playerEntry: 'main' });
    });

    it('simulates a championship the career is not in, the same on every read', async () => {
      const { store } = await build({ career: careerWith({}, '2027-12-31') });
      const first = await store.results({ series: CUP.id });

      expect(first.playerSeat).toBeNull();
      expect(first.rounds).toHaveLength(2);
      expect(await store.results({ series: CUP.id })).toEqual(first);
    });

    it("races a drawn historic event the career is not in off the season's own copy", async () => {
      const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }, '2027-02-10') });
      const results = await store.results({ series: 'h1' });

      expect(results).toMatchObject({
        championship: { id: 'h1' }, season: 0, edition: 0, playerSeat: null, playerEntry: null,
      });
      expect(results.rounds).toHaveLength(1);
    });
  });

  describe('launch', () => {
    it('loads the round into the race slot under its run id and sends it out', async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] });
      const { store, race } = await build({ career });
      await store.launch({ series: CUP.id, round: 'one', scale: 2 });

      expect(race.loaded.map((one) => one.definition.id)).toEqual(['test-cup/one']);
      expect(race.launches).toEqual([2]);
    });

    it("asks for the round's clutch, over the season's", async () => {
      const career = careerWith({
        entries: [makeEntry({ clutch: 'wheel', events: [makeEvent('one', '2027-01-01', { clutch: 'pedals' })] })],
      });
      const { store, race } = await build({ career });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(race.clutches).toEqual(['pedals']);
    });

    it('charges a fee and a rent less what sponsors take off, each line saying who took what', async () => {
      const career = makeCareer({
        ...careerWith({
          entries: [makeEntry({
            car: { model: 'test_car', source: 'rented' },
            events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })],
          })],
        }),
        sponsors: [sponsorDeal({
          slot: 'partner', perks: [{ kind: 'feeShare', share: 20 }, { kind: 'rentShare', share: 25 }],
        })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.ledger).toEqual([
        expect.objectContaining({
          kind: 'fee', amount: -1200, offBy: [{ sponsor: 'Halden Lubricants', amount: 300, share: 20 }],
        }),
        expect.objectContaining({
          kind: 'rent', amount: -600, offBy: [{ sponsor: 'Halden Lubricants', amount: 200, share: 25 }],
        }),
      ]);
      expect(store.get()?.money).toBe(98_200);
    });

    it("moves the clock to an event raced ahead of it", async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-03-07')] })] });
      const { store } = await build({ career });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.date).toBe('2027-03-07');
    });

    it('refuses to race past an earlier round unasked, and gives it up once confirmed', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
      });
      const { store } = await build({ career });

      await expect(store.launch({ series: CUP.id, round: 'two' }))
        .rejects.toMatchObject({ code: 'career.event.earlierPending' });

      await store.launch({ series: CUP.id, round: 'two', skip: true });

      expect(entryOf(store.get()).events[0].status).toBe('missed');
    });

    it('costs the season nothing when the launch fails to start', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
      });
      const { store, race } = await build({ career });
      race.launch = async () => { throw new Error('Content Manager is not there'); };

      await expect(store.launch({ series: CUP.id, round: 'two', skip: true })).rejects.toThrow('Content Manager');
      expect(entryOf(store.get()).events[0].status).toBe('scheduled');
      expect(store.get()?.date).toBe('2027-01-01');
    });

    it('pays the entry fee as the first session goes out, and only once', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })] })],
      });
      const { store } = await build({ career });
      await store.launch({ series: CUP.id, round: 'one' });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.money).toBe(98_500);
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        key: 'fee:test-cup/one', kind: 'fee', amount: -1500, round: 'one',
      })]);
    });

    it('refuses a launch the career cannot pay for, sending nothing out', async () => {
      const career = makeCareer({
        ...careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })] })] }),
        money: 1000,
      });
      const { store, race } = await build({ career });

      await expect(store.launch({ series: CUP.id, round: 'one' }))
        .rejects.toMatchObject({ code: 'career.money.short', params: { fee: 1500, money: 1000 } });
      expect(race.launches).toEqual([]);
    });

    it("pays a rented car's rent beside the fee, and only once", async () => {
      const career = careerWith({
        entries: [makeEntry({
          car: { model: 'test_car', source: 'rented' },
          events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })],
        })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.launch({ series: CUP.id, round: 'one' });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.money).toBe(97_700);
      expect(store.get()?.ledger).toEqual([
        expect.objectContaining({ key: 'fee:test-cup/one', kind: 'fee', amount: -1500 }),
        expect.objectContaining({
          key: 'rent:test-cup/one', kind: 'rent', amount: -800, car: { model: 'test_car', name: 'Car test_car' },
        }),
      ]);
    });

    it('charges no more rent than the rung the class sits on can carry', async () => {
      const rookie = { ...CUP, entries: [{ ...CUP.entries[0], ladder: { ...CUP.entries[0].ladder, tier: 5 } }] };
      const career = careerWith({
        entries: [makeEntry({
          championship: rookie,
          car: { model: 'test_car', source: 'rented' },
          events: [makeEvent('one', '2027-01-01', { entryFee: 500 })],
        })],
      });
      const { store } = await build({ career, cars: [TEST_CAR], prices: { test_car: 200_000 } });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.ledger).toContainEqual(expect.objectContaining({ kind: 'rent', amount: -1050 }));
    });

    it('charges an owned car no rent', async () => {
      const career = garaged([makeEntry({
        car: { model: 'test_car', skin: 'blue', source: 'owned' },
        events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })],
      })]);
      const { store } = await build({ career, cars: [TEST_CAR], prices: PRICES });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.ledger.map((line) => line.kind)).toEqual(['fee']);
    });

    it('refuses a launch the fee and the rent together come to more than the career holds', async () => {
      const career = makeCareer({
        ...careerWith({
          entries: [makeEntry({
            car: { model: 'test_car', source: 'rented' },
            events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })],
          })],
        }),
        money: 2000,
      });
      const { store, race } = await build({ career, cars: [TEST_CAR], prices: PRICES });

      await expect(store.launch({ series: CUP.id, round: 'one' }))
        .rejects.toMatchObject({ code: 'career.money.short', params: { fee: 2300, money: 2000 } });
      expect(race.launches).toEqual([]);
    });

    it('charges nothing when the launch fails to start', async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { entryFee: 1500 })] })],
      });
      const { store, race } = await build({ career });
      race.launch = async () => { throw new Error('Content Manager is not there'); };

      await expect(store.launch({ series: CUP.id, round: 'one' })).rejects.toThrow('Content Manager');
      expect(store.get()?.money).toBe(100_000);
      expect(store.get()?.ledger).toEqual([]);
    });

    it("races under the career's own driver rather than the default one", async () => {
      const career = makeCareer({
        ...careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] }),
        driver: { name: 'Oksana Melnyk', nation: 'UKR' },
      });
      const { store, race } = await build({ career, settings: { driverName: 'Someone Else' } });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(race.loaded[0].definition.playerCar).toMatchObject({
        driver: 'Oksana Melnyk', nationCode: 'UKR', nationality: expect.any(String),
      });
    });

    it('refuses a round of a championship the career is not in', async () => {
      const { store } = await build({ career: careerWith({}) });

      await expect(store.launch({ series: CUP.id, round: 'one' }))
        .rejects.toMatchObject({ code: 'career.event.notEntered' });
    });

    it("lowers the round over the career's own opponents, or the app's while it follows them", async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] });
      const { store, series } = await build({ career, settings: { opponents: { strength: 90, aggression: 20 } } });
      const seen: unknown[] = [];
      const lower = series.lowerRound;
      series.lowerRound = async (championship, request, step, opponents) => {
        seen.push(opponents);

        return lower(championship, request, step, opponents);
      };
      await store.event({ series: CUP.id, round: 'one' });
      await store.setSettings({ opponents: { strength: 70, aggression: 60 } });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(seen[0]).toEqual({ strength: 90, aggression: 20 });
      expect(seen.at(-1)).toEqual({ strength: 70, aggression: 60 });
    });

    it('lowers the round as the career allows rain in it', async () => {
      const career = careerWith({
        entries: [makeEntry({ rain: false, events: [makeEvent('one', '2027-01-01')] })],
      });
      const { store, series } = await build({ career });
      const seen: (boolean | undefined)[] = [];
      const lower = series.lowerRound;
      series.lowerRound = async (championship, request, step, opponents) => {
        seen.push(request.rain);

        return lower(championship, request, step, opponents);
      };
      await store.event({ series: CUP.id, round: 'one' });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(seen).toEqual([false, false]);
    });

    it("launches with the career's own driving aids, or the app's while it follows them", async () => {
      const career = careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] });
      const { store, race } = await build({ career, settings: { drivingAids: { abs: 2 } } });
      const aids: (DrivingAids | undefined)[] = [];
      race.launch = async (options) => {
        aids.push(options?.aids);

        return race.get();
      };
      await store.launch({ series: CUP.id, round: 'one' });
      await store.setSettings({ drivingAids: { abs: 0, autoClutch: true } });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(aids).toEqual([{ abs: 2 }, { abs: 0, autoClutch: true }]);
    });

    it('clashes two events on one day unless the career allows them', async () => {
      const other = makeChampionship({ id: 'other-cup', name: 'Other Cup' });
      const career = careerWith({
        entries: [
          makeEntry({ events: [makeEvent('one', '2027-03-07')] }),
          makeEntry({
            series: other.id,
            championship: other,
            events: [makeEvent('one', '2027-03-07', { raceId: 'other-cup/one' })],
          }),
        ],
      });
      const { store } = await build({ career });

      await expect(store.launch({ series: CUP.id, round: 'one' }))
        .rejects.toMatchObject({ code: 'career.event.sameDay' });

      await store.setSettings({ allowSameDayEvents: true });
      await store.launch({ series: CUP.id, round: 'one' });

      expect(store.get()?.date).toBe('2027-03-07');
    });

    describe('a historic event the season drew', () => {
      it('accepts an invitation still to be answered on the way, charging nothing', async () => {
        const { store, race } = await build({ career: invited() });
        await store.launch({
          series: 'h1', round: 'only', accept: true,
        });

        expect(race.loaded.map((one) => one.definition.id)).toEqual([H1_RACE]);
        expect(entryOf(store.get(), 'h1')).toMatchObject({ playerSeat: 'seat-1', car: { model: 'test_car' } });
        expect(mailOf(store.get())?.reply?.answer).toBe('accepted');
        expect(store.get()?.date).toBe('2027-02-03');
        expect(store.get()?.money).toBe(100_000);
        expect(store.get()?.ledger).toEqual([]);
      });

      it('keeps the rung its invitation was decided on, on the entry its purse is paid from', async () => {
        const draw = drawnHistoric({
          invitation: {
            on: '2027-01-06', outcome: 'invited', discipline: Discipline.ROAD, rung: 3, chance: 60,
          },
        });
        const { store } = await build({ career: topRung(draw, '2027-01-10', [invitationTo(draw)]) });
        await store.launch({
          series: 'h1', round: 'only', accept: true,
        });

        expect(entryOf(store.get(), 'h1')?.rung).toBe(3);
        expect((await store.event({ series: 'h1', round: 'only' })).historic?.rung).toBe(3);
      });

      it('says the rung its purse is paid at before it is entered: its invitation\'s, else the career\'s own', async () => {
        const draw = drawnHistoric({
          invitation: {
            on: '2027-01-06', outcome: 'invited', discipline: Discipline.ROAD, rung: 3, chance: 60,
          },
        });
        const decided = await build({ career: topRung(draw, '2027-01-10', [invitationTo(draw)]) });
        const undrawn = await build({ career: topRung() });

        expect((await decided.store.event({ series: 'h1', round: 'only' })).historic?.rung).toBe(3);
        expect((await undrawn.store.event({ series: 'h1', round: 'only' })).historic?.rung).toBe(1);
      });

      it('refuses an invitation still to be answered unless the launch accepts it', async () => {
        const { store, race } = await build({ career: invited() });

        await expect(store.launch({ series: 'h1', round: 'only' }))
          .rejects.toMatchObject({ code: 'career.event.notEntered' });
        expect(race.launches).toEqual([]);
      });

      it('leaves the invitation unanswered when the launch fails to start', async () => {
        const { store, race } = await build({ career: invited() });
        race.launch = async () => { throw new Error('Content Manager is not there'); };

        await expect(store.launch({
          series: 'h1', round: 'only', accept: true,
        })).rejects.toThrow('Content Manager');
        expect(mailOf(store.get())?.reply).toBeUndefined();
        expect(store.get()?.seasons[0].entries).toEqual([]);
      });

      it("pays the class's fee for an event entered at its own cost", async () => {
        const { store } = await build({ career: careerWith({ historicEvents: [drawnHistoric()] }) });
        await store.enrol({ series: 'h1', entry: 'main', car: { model: 'test_car', skin: 'red' } });
        await store.launch({ series: 'h1', round: 'only' });

        expect(store.get()?.money).toBe(97_500);
        expect(store.get()?.ledger).toEqual([
          expect.objectContaining({ key: `fee:${H1_RACE}`, kind: 'fee', amount: -2_500 }),
        ]);
      });

      it('refuses to race past an invitation still to be answered unasked', async () => {
        const career = invited();
        const { store } = await build({
          career: makeCareer({
            ...career,
            seasons: [{ ...career.seasons[0], entries: [makeEntry({ events: [makeEvent('one', '2027-03-07')] })] }],
          }),
        });

        await expect(store.launch({ series: CUP.id, round: 'one' }))
          .rejects.toMatchObject({ code: 'career.event.earlierPending' });

        await store.launch({ series: CUP.id, round: 'one', skip: true });

        expect(store.get()?.date).toBe('2027-03-07');
        expect(mailOf(store.get())?.reply).toBeUndefined();
      });

      /**
       * A career holding an invitation still to be answered, entered in the
       * cup with a round on the invited event's own day.
       * @returns The career
       */
      const sameDay = (): Career => {
        const career = invited();

        return makeCareer({
          ...career,
          seasons: [{ ...career.seasons[0], entries: [makeEntry({ events: [makeEvent('one', '2027-02-03')] })] }],
        });
      };

      // Guards a fix: an invitation on the launched event's own day was refused
      // as an earlier event pending, rather than as the clash it is.
      it('refuses to race over an invitation on the same day as a clash', async () => {
        const { store } = await build({ career: sameDay() });

        await expect(store.launch({ series: CUP.id, round: 'one' }))
          .rejects.toMatchObject({ code: 'career.event.sameDay' });
      });

      it('leaves an invitation on the same day alone when the career allows two events a day', async () => {
        const { store } = await build({ career: sameDay(), careerSettings: { allowSameDayEvents: true } });
        await store.launch({ series: CUP.id, round: 'one' });

        expect(mailOf(store.get())?.reply).toBeUndefined();
      });

      // Guards a fix: an invitation on the launched event's own day was listed
      // as given up, yet left waiting - answerable after the clash it lost to.
      it('declines an invitation on the same day once the launch is confirmed', async () => {
        const { store } = await build({ career: sameDay() });
        await store.launch({ series: CUP.id, round: 'one', skip: true });

        expect(mailOf(store.get())?.reply).toEqual({ answer: 'declined', on: '2027-02-03' });
        expect(store.get()?.seasons[0].entries.map((one) => one.series)).toEqual([CUP.id]);
      });
    });
  });

  describe('adopting a result', () => {
    /**
     * A career entered in the cup, its first round on the 7 March.
     * @returns The career
     */
    const entered = (): Career => careerWith({
      entries: [makeEntry({ events: [makeEvent('one', '2027-03-07'), makeEvent('two', '2027-06-06')] })],
    });

    /**
     * What the race store pushes once launches of the cup's first round land.
     * @param completed How many have
     * @param launchCount How many the event runs
     * @returns The state
     */
    const landed = (completed: number, launchCount = 2) => raceSetup({
      owner: CAREER_ID,
      plan: makePlan(CUP.eventFormats[0].sessions.slice(0, launchCount)),
      state: {
        raceId: 'test-cup/one', launchCount, completed: Array.from({ length: completed }, (unused, at) => record(at)),
      },
    });

    it('records a launch on its round the moment it lands', async () => {
      const { store, race } = await build({ career: entered() });
      race.push(landed(1));
      await settled();
      const [one] = entryOf(store.get()).events;

      expect(one.sessions).toHaveLength(1);
      expect(one.status).toBe('scheduled');
    });

    it('closes the round once its last launch lands, and moves the clock to its day', async () => {
      const { store, race } = await build({ career: entered() });
      race.push(landed(2));
      await settled();

      expect(entryOf(store.get()).events[0].status).toBe('raced');
      expect(store.get()?.date).toBe('2027-03-07');
    });

    it('ignores a push while a launch is still out, or one holding nothing new', async () => {
      const { store, race } = await build({ career: entered() });
      race.push({ ...landed(1), status: { ...landed(1).status, phase: 'waiting' } });
      await settled();

      expect(entryOf(store.get()).events[0].sessions).toHaveLength(0);

      race.push(landed(1));
      await settled();
      const before = store.get();
      race.push(landed(1));
      await settled();

      expect(store.get()).toBe(before);
    });

    it('autosaves once a launch lands, saying which session it followed', async () => {
      const { store, race } = await build({ career: entered() });
      const heard: string[][] = [];
      store.onSaves((saves) => heard.push(saves.saves.map((one) => one.id)));
      const files = memoryDisk();
      race.push(landed(1));
      await store.flush();
      await settled();
      const [session] = CUP.eventFormats[0].sessions;

      expect(JSON.parse(files.get(saveFile('autosave-1')) ?? '{}')).toMatchObject({
        kind: 'auto',
        moment: {
          kind: 'session',
          seriesName: CUP.name,
          roundName: CUP.rounds[0].name,
          session: { name: session.name ?? null, type: session.type },
        },
      });
      expect(heard).toEqual([['autosave-1']]);
    });

    it('keeps no more autosaves than settings ask for', async () => {
      const { store, race } = await build({ career: entered(), settings: { autosaves: 1 } });
      const files = memoryDisk();
      race.push(landed(1));
      await settled();
      race.push(landed(2));
      await settled();
      await store.flush();

      expect([...files.keys()].filter((file) => file.includes('autosave-'))).toEqual([saveFile('autosave-1')]);
      expect(JSON.parse(files.get(saveFile('autosave-1')) ?? '{}').state.seasons[0].entries[0].events[0].status)
        .toBe('raced');
    });

    // Two careers can race a round under the same id, so a result another
    // career put in the slot must never land on this one.
    it('ignores a result another career put in the slot', async () => {
      const { store, race } = await build({ career: entered() });
      const before = store.get();
      race.push({ ...landed(2), owner: OTHER_ID });
      await settled();

      expect(store.get()).toBe(before);
    });

    it("ignores a race that is none of the career's rounds", async () => {
      const { store, race } = await build({ career: entered() });
      const before = store.get();
      const other = landed(2);
      race.push({ ...other, plan: other.plan && { ...other.plan, raceId: 'quick/abc' } });
      await settled();

      expect(store.get()).toBe(before);
    });

    describe('debriefing it', () => {
      /**
       * What the race store pushes once the cup's first round has run whole,
       * the player's seat leading a class of four and winning its race.
       * @param completed How many launches have landed
       * @returns The state
       */
      const run = (completed = 3) => {
        const plan = makePlan(CUP.eventFormats[0].sessions);

        return raceSetup({
          owner: CAREER_ID,
          plan: {
            ...plan,
            grid: plan.grid.map((row, at) => ({ ...row, entry: 'main', seat: at === 0 ? 'seat-2' : `seat-x${at}` })),
          },
          state: {
            raceId: 'test-cup/one',
            launchCount: 3,
            completed: [
              record(0), record(1), { ...record(2), gridOrder: [0, 1, 2, 3], classification: [0, 1, 2, 3] },
            ].slice(0, completed),
          },
        });
      };

      it("sends the engineer's debrief once the round's last launch lands", async () => {
        const { store, race } = await build({ career: entered() });
        race.push(run());
        await settled();

        expect(store.get()?.inbox.find((mail) => mail.kind === 'debrief')).toMatchObject({
          id: 'debrief:test-cup/one',
          arrived: '2027-03-07',
          opened: false,
          from: { role: 'engineer' },
          debrief: { raceId: 'test-cup/one', sessions: [{ type: 'race', place: 1, of: 4 }] },
        });
      });

      it('sends none while the round is part-way', async () => {
        const { store, race } = await build({ career: entered() });
        race.push(run(2));
        await settled();

        expect(store.get()?.inbox.filter((mail) => mail.kind === 'debrief')).toEqual([]);
      });

      it('sends none in a standalone championship', async () => {
        const { store, race } = await build({ closed: true });
        putStandalone(folderDisk().files, { ...entered(), id: OTHER_ID, kind: 'championship' });
        await store.open(OTHER_ID);
        race.push({ ...run(), owner: OTHER_ID });
        await settled();

        expect(store.get()?.seasons[0].entries[0].events[0].status).toBe('raced');

        expect(store.get()?.inbox).toEqual([]);
      });
    });

    describe('rating it', () => {
      /**
       * What the race store pushes once the cup's first round has run whole:
       * practice and qualifying with nothing read back, then a race the player
       * won from the four cars on the grid.
       * @returns The state
       */
      const won = () => raceSetup({
        owner: CAREER_ID,
        plan: makePlan(CUP.eventFormats[0].sessions),
        state: {
          raceId: 'test-cup/one',
          launchCount: 3,
          completed: [record(0), record(1), { ...record(2), gridOrder: [0, 1, 2, 3], classification: [0, 1, 2, 3] }],
        },
      });

      it('rates the race the player drove, moving its discipline and the global rating', async () => {
        const career = entered();
        const { store, race } = await build({ career });
        race.push(won());
        await settled();
        const rated = store.get();
        const [line] = rated?.ratingLog ?? [];

        expect(rated?.ratingLog).toEqual([expect.objectContaining({
          key: 'session:test-cup/one:2', kind: 'race', discipline: Discipline.ROAD, series: CUP.id, round: 'one',
        })]);
        // A win from a field rated above the player can only gain.
        expect(line.change).toBeGreaterThan(0);
        expect(line.globalChange).toBeGreaterThan(0);
        expect(rated?.rating.road).toBe(career.rating.road + line.change);
        expect(rated?.globalRating).toBe(career.globalRating + line.globalChange);
        expect(rated?.rating.sportscar).toBe(career.rating.sportscar);
      });

      it('rates a session once, however many times the career settles after it', async () => {
        const { store, race } = await build({ career: entered() });
        race.push(won());
        await settled();
        const rated = store.get();
        await store.setSettings({ allowSameDayEvents: true });
        race.push(won());
        await settled();

        expect(store.get()?.ratingLog).toEqual(rated?.ratingLog);
        expect(store.get()?.rating).toEqual(rated?.rating);
        expect(store.get()?.globalRating).toBe(rated?.globalRating);
      });
    });
  });

  describe('settling up', () => {
    it('starts news on the day the career is first settled, and keeps that day after', async () => {
      const { store } = await build({ career: careerWith({}, '2027-03-07') });
      await store.setSettings({ allowSameDayEvents: true });

      expect(store.get()?.newsFrom).toBe('2027-03-07');

      await store.advanceTo('2027-04-01');

      expect(store.get()?.newsFrom).toBe('2027-03-07');
    });

    it('pays a prize the career has earned whatever command settles it, and only once', async () => {
      const championship = makeChampionship({
        prizes: { positions: [1000, 600] }, entries: [makeClassEntry({ seats: FULL_GRID })],
      });
      const place: RacePlace = {
        seat: 'seat-2',
        entry: 'main',
        team: null,
        driver: 'Test Driver',
        position: 2,
        classPosition: 2,
        qualifyingPosition: null,
        fastestLap: false,
        finishPoints: 18,
        fastestLapPoints: 0,
        qualifyingPoints: 0,
        points: 18,
      };
      const raced = makeEvent('one', '2027-03-07', {
        status: 'raced',
        score: {
          round: 'one',
          recordedAt: '2027-03-07T18:00:00.000Z',
          races: [{
            launch: 2, session: null, name: 'Race', pointsSystem: 'standard', places: [place],
          }],
        },
      });
      const career = careerWith({ entries: [makeEntry({ championship, events: [raced] })] }, '2027-03-07');
      const { store } = await build({ career });
      await store.setSettings({ allowSameDayEvents: true });
      await store.setSettings({ allowSameDayEvents: false });

      expect(store.get()?.money).toBe(100_600);
      expect(store.get()?.ledger).toEqual([expect.objectContaining({
        key: 'race:test-cup/one:2', kind: 'race', amount: 600, place: 2,
      })]);
    });
  });

  describe('saves', () => {
    it("lists a career's saves, newest first, whether it is open or not", async () => {
      const { store } = await build({ closed: true });
      const files = memoryDisk();
      putSave(files, 'quicksave', careerWith({}));
      files.set(saveFile(NAMED_ID), JSON.stringify({
        ...JSON.parse(files.get(saveFile('quicksave')) ?? '{}'),
        id: NAMED_ID,
        kind: 'named',
        name: 'Later',
        savedAt: '2027-01-01T08:00:00.000Z',
      }));

      expect((await store.saves(CAREER_ID)).map((one) => one.id)).toEqual([NAMED_ID, 'quicksave']);
    });

    it('answers none for a career with no saves yet', async () => {
      const { store } = await build({ closed: true });
      memoryDisk();

      expect(await store.saves(CAREER_ID)).toEqual([]);
    });
  });

  describe('quickSave', () => {
    it('saves where the career has got to, and nothing of who races it', async () => {
      const { store } = await build({ career: careerWith({}, '2027-02-14') });
      const files = memoryDisk();
      const saves = await store.quickSave();
      const written = JSON.parse(files.get(saveFile('quicksave')) ?? '{}');

      expect(saves.map((one) => [one.id, one.kind])).toEqual([['quicksave', 'quick']]);
      expect(written).toMatchObject({ kind: 'quick', date: '2027-02-14', state: { date: '2027-02-14' } });
      expect(written.state).not.toHaveProperty('driver');
    });

    it('writes over the one quick save there is', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();
      await store.advanceTo('2027-02-01');

      expect(await store.quickSave()).toEqual([expect.objectContaining({ id: 'quicksave', date: '2027-02-01' })]);
    });

    it('tells everyone watching the saves', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      const heard: string[] = [];
      store.onSaves((saves) => heard.push(saves.career));
      await store.quickSave();

      expect(heard).toEqual([CAREER_ID]);
    });

    it('refuses with no career open', async () => {
      const { store } = await build({ closed: true });

      await expect(store.quickSave()).rejects.toMatchObject({ code: 'career.none' });
    });
  });

  describe('save', () => {
    it('makes a save of its own under each name', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.save({ name: 'First' });
      const saves = await store.save({ name: '  Second  ' });

      expect(saves.map((one) => one.name).sort()).toEqual(['First', 'Second']);
      expect(saves.every((one) => one.kind === 'named' && /^[0-9a-f-]{36}$/.test(one.id))).toBe(true);
    });

    it('writes over the named save it is asked to, keeping its id', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      const [first] = await store.save({ name: 'First' });
      await store.advanceTo('2027-02-01');
      const saves = await store.save({ name: 'Renamed', over: first.id });

      expect(saves).toEqual([expect.objectContaining({ id: first.id, name: 'Renamed', date: '2027-02-01' })]);
    });

    it('never writes over the quick save or an autosave', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();

      await expect(store.save({ name: 'Mine', over: 'quicksave' })).rejects.toMatchObject({ code: 'save.protected' });
      await expect(store.save({ name: 'Mine', over: 'autosave-1' })).rejects.toMatchObject({ code: 'save.protected' });
    });

    it('refuses to write over a save that is not there', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();

      await expect(store.save({ name: 'Mine', over: NAMED_ID })).rejects.toMatchObject({ code: 'save.notFound' });
    });

    it('refuses a name with nothing in it', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();

      await expect(store.save({ name: '   ' })).rejects.toMatchObject({ code: 'save.unnamed' });
    });
  });

  describe('load', () => {
    it('puts the career back where the save stood, and says which save it was', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();
      await store.advanceTo('2027-02-01');
      const loaded = await store.load(CAREER_ID, 'quicksave');

      expect(loaded.career.date).toBe('2027-01-01');
      expect(store.get()?.date).toBe('2027-01-01');
      expect(loaded.save).toMatchObject({ id: 'quicksave', kind: 'quick' });
      expect(loaded.save).not.toHaveProperty('state');
    });

    it('keeps the driver as they are now, since a save holds none', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();
      await store.setDriver({ name: 'Renamed', nation: null });
      await store.load(CAREER_ID, 'quicksave');

      expect(store.get()?.driver.name).toBe('Renamed');
    });

    it('writes the state it put back through to state.json', async () => {
      const { store } = await build({ career: careerWith({}) });
      const files = memoryDisk();
      await store.quickSave();
      await store.advanceTo('2027-02-01');
      await store.load(CAREER_ID, 'quicksave');
      await store.flush();

      expect(JSON.parse(files.get(path.join(folderOf(), 'state.json')) ?? '{}').date).toBe('2027-01-01');
    });

    it('opens a career that is not open, as the Careers page loads one', async () => {
      const career = careerWith({}, '2027-03-01');
      const { store } = await build({ closed: true });
      const files = memoryDisk([career]);
      putSave(files, 'quicksave', { ...career, date: '2027-02-01' });
      await store.load(CAREER_ID, 'quicksave');

      expect(store.get()).toMatchObject({ id: CAREER_ID, date: '2027-02-01', driver: career.driver });
    });

    it('refuses the save of a career that is not there', async () => {
      const { store } = await build({ closed: true });
      const files = memoryDisk();
      putSave(files, 'quicksave', careerWith({}));

      await expect(store.load(CAREER_ID, 'quicksave')).rejects.toMatchObject({ code: 'career.notFound' });
      expect(store.get()).toBeNull();
    });

    it('lists only the results the loaded state raced, leaving the others on disk', async () => {
      const raced = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { sessions: [record(0)] })] })],
      });
      const { store, race } = await build({ career: raced });
      const files = memoryDisk([raced]);
      putSave(files, 'quicksave', careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] }));

      expect(race.lists('launch-0.json')).toBe(true);

      await store.load(CAREER_ID, 'quicksave');

      expect(race.lists('launch-0.json')).toBe(false);
      expect(rm).not.toHaveBeenCalledWith(expect.stringContaining('launch-0'), expect.anything());
    });

    /**
     * A career part-way through the cup's first round, the race store's slot
     * holding the same launches.
     * @returns The career and its harness
     */
    const partWay = async () => {
      const career = careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { sessions: [record(0)] })] })],
      });
      const built = await build({ career });
      built.race.push(raceSetup({
        owner: CAREER_ID,
        definition: { id: 'test-cup/one' } as RaceSetup['definition'],
        plan: makePlan(CUP.eventFormats[0].sessions.slice(0, 2)),
        state: { raceId: 'test-cup/one', launchCount: 2, completed: [record(0)] },
      }));
      await settled();

      return { career, ...built };
    };

    it("empties the race slot when the save holds the slot's event at another point", async () => {
      const { career, store, race } = await partWay();
      const files = memoryDisk([career]);
      putSave(files, 'quicksave', careerWith({ entries: [makeEntry({ events: [makeEvent('one', '2027-01-01')] })] }));
      await store.load(CAREER_ID, 'quicksave');

      expect(race.slot()).toBeNull();
    });

    // Counting them was not enough: a timeline left and raced again holds as
    // many sessions as the save, but not the same ones.
    it('empties the race slot when the save holds as many launches of the event but other ones', async () => {
      const { career, store, race } = await partWay();
      const files = memoryDisk([career]);
      const other = { ...record(0), completedAt: '2027-01-01T08:00:00.000Z', archive: 'launch-other.json' };
      putSave(files, 'quicksave', careerWith({
        entries: [makeEntry({ events: [makeEvent('one', '2027-01-01', { sessions: [other] })] })],
      }));
      await store.load(CAREER_ID, 'quicksave');

      expect(race.slot()).toBeNull();
    });

    it('leaves the race slot alone when the save holds the event just where the slot does', async () => {
      const { career, store, race } = await partWay();
      const files = memoryDisk([career]);
      putSave(files, 'quicksave', career);
      await store.load(CAREER_ID, 'quicksave');

      expect(race.slot()?.completed).toHaveLength(1);
    });

    it('refuses while a launch is out, leaving the career as it was', async () => {
      const { store, race } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();
      await store.advanceTo('2027-02-01');
      race.push(raceSetup({ status: { ...raceSetup().status, phase: 'waiting' } }));
      await settled();

      await expect(store.load(CAREER_ID, 'quicksave')).rejects.toMatchObject({ code: 'run.inFlight' });
      expect(store.get()?.date).toBe('2027-02-01');
    });

    it('sets a save that does not read aside rather than loading it', async () => {
      const { store } = await build({ career: careerWith({}) });
      const files = memoryDisk();
      files.set(saveFile('quicksave'), '{ not json');

      await expect(store.load(CAREER_ID, 'quicksave')).rejects.toMatchObject({ code: 'save.unreadable' });
      expect(copyFile).toHaveBeenCalledWith(
        saveFile('quicksave'),
        expect.stringContaining('quicksave.corrupt-1.json'),
        expect.any(Number),
      );
    });

    it('refuses a save that is not there', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();

      await expect(store.load(CAREER_ID, 'quicksave')).rejects.toMatchObject({ code: 'save.notFound' });
    });
  });

  describe('renameSave', () => {
    it('renames a named save, keeping when it was taken and what it holds', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      const [first] = await store.save({ name: 'First' });
      jest.setSystemTime(new Date('2027-01-05T09:00:00.000Z'));
      const saves = await store.renameSave(CAREER_ID, first.id, ' Second ');

      expect(saves).toEqual([{ ...first, name: 'Second' }]);
    });

    it('never renames the quick save or an autosave', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();

      await expect(store.renameSave(CAREER_ID, 'quicksave', 'Mine')).rejects.toMatchObject({ code: 'save.protected' });
      await expect(store.renameSave(CAREER_ID, 'autosave-1', 'Mine')).rejects.toMatchObject({ code: 'save.protected' });
    });
  });

  describe('deleteSave', () => {
    it('deletes a named save and answers with those left', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();
      const named = (await store.save({ name: 'First' })).find((one) => one.kind === 'named');
      if (!named) throw new Error('not saved');

      expect((await store.deleteSave(CAREER_ID, named.id)).map((one) => one.id)).toEqual(['quicksave']);
    });

    it('never deletes the quick save or an autosave', async () => {
      const { store } = await build({ career: careerWith({}) });
      memoryDisk();
      await store.quickSave();

      await expect(store.deleteSave(CAREER_ID, 'quicksave')).rejects.toMatchObject({ code: 'save.protected' });
      await expect(store.deleteSave(CAREER_ID, 'autosave-1')).rejects.toMatchObject({ code: 'save.protected' });
    });
  });

  describe('savesFolderOf', () => {
    it("answers the career's saves folder, making it first", async () => {
      jest.mocked(access).mockResolvedValue(undefined);
      const { store } = await build({ closed: true });
      const folder = await store.savesFolderOf(CAREER_ID);

      expect(folder).toBe(path.join(folderOf(), 'saves'));
      expect(mkdir).toHaveBeenCalledWith(folder, { recursive: true });
    });

    // A folder made for a career that is not there is one list trips over on
    // every read after.
    it('makes nothing for a career that is not there', async () => {
      jest.mocked(access).mockRejectedValue(errno('ENOENT'));
      const { store } = await build({ closed: true });

      await expect(store.savesFolderOf(OTHER_ID)).rejects.toMatchObject({ code: 'career.notFound' });
      expect(mkdir).not.toHaveBeenCalledWith(expect.stringContaining('saves'), expect.anything());
    });
  });

  describe('backupName', () => {
    it('names the backup after the driver and the day the clock stands at', async () => {
      onDisk([makeCareer({ date: '2027-06-14', driver: { name: 'Eterry', nation: 'GBR' } })]);
      const { store } = await build({ closed: true });

      expect(await store.backupName(CAREER_ID)).toBe('eterry-career-2027-06-14.zip');
    });

    it('reads the open career from memory, which is ahead of its file', async () => {
      const { store } = await build({ career: careerWith({}) });
      await store.setDriver({ name: 'Oksana', nation: 'UKR' });

      expect(await store.backupName(CAREER_ID)).toBe('oksana-career-2027-01-01.zip');
    });

    it('refuses a career that is not there', async () => {
      const { store } = await build({ closed: true });

      await expect(store.backupName(OTHER_ID)).rejects.toMatchObject({ code: 'career.notFound' });
    });
  });

  describe('backup', () => {
    it("writes the career's folder as one zip, saying when, and how many saves and results went in", async () => {
      const { store } = await build({ closed: true });
      const career = careerWith({});
      const { files, zips } = folderDisk([career]);
      putSave(files, 'quicksave', career);
      files.set(path.join(folderOf(), 'results', '2027-03-07T10-00-00.json'), '{}');
      files.set(path.join(folderOf(), 'notes.txt'), 'not a career file');

      const written = await store.backup(CAREER_ID, 'D:\\out\\career.zip');
      const entries = await unpackZip(zips.get('D:\\out\\career.zip') ?? Buffer.alloc(0));

      expect(written).toEqual({ file: 'D:\\out\\career.zip', saves: 1, results: 1 });
      expect(entries.map((one) => one.name)).toEqual([
        'backup.json', 'career.json', 'state.json', 'saves/quicksave.json', 'results/2027-03-07T10-00-00.json',
      ]);
      expect(JSON.parse(entries[0].data.toString())).toEqual({
        version: 1, kind: 'career', backedUpAt: NOW.toISOString(),
      });
    });

    it('writes whatever the open career still had to write first', async () => {
      const { store } = await build({ career: careerWith({}) });
      const { zips } = folderDisk([careerWith({})]);
      await store.setDriver({ name: 'Oksana', nation: 'UKR' });
      await store.backup(CAREER_ID, 'D:\\out\\career.zip');
      const entries = await unpackZip(zips.get('D:\\out\\career.zip') ?? Buffer.alloc(0));
      const profile = JSON.parse(entries.find((one) => one.name === 'career.json')?.data.toString() ?? '{}');

      expect(profile.driver.name).toBe('Oksana');
    });

    it('refuses a career that is not there, writing nothing', async () => {
      const { store } = await build({ closed: true });
      const { zips } = folderDisk();

      await expect(store.backup(OTHER_ID, 'D:\\out\\career.zip')).rejects.toMatchObject({ code: 'career.notFound' });
      expect(zips.size).toBe(0);
    });
  });

  describe('readBackup', () => {
    it('says what a backup holds, restoring nothing of it', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk();
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));

      expect(await store.readBackup(BACKUP_FILE, 'career')).toMatchObject({
        file: BACKUP_FILE,
        career: { id: CAREER_ID, date: '2027-06-14' },
        saves: 0,
        results: 1,
        backedUpAt: '2027-06-14T21:40:00.000Z',
        here: null,
      });
      expect(files.size).toBe(0);
    });

    it('says when the career it holds is here already', async () => {
      const { store } = await build({ closed: true });
      const { zips } = folderDisk([careerWith({})]);
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));

      expect((await store.readBackup(BACKUP_FILE, 'career')).here).toMatchObject({ id: CAREER_ID, date: '2027-01-01' });
    });

    // Fixed: a career listed once was taken to be here for good, so one
    // deleted outside the app still read as the copy a restore would replace.
    it('finds no career here once its folder is deleted outside the app', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk([careerWith({})]);
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));
      await store.list('career');
      [...files.keys()].filter((file) => file.startsWith(folderOf())).forEach((file) => files.delete(file));

      expect((await store.readBackup(BACKUP_FILE, 'career')).here).toBeNull();
    });

    it('refuses a backup of the other kind, saying where it is restored from', async () => {
      const { store } = await build({ closed: true });
      const { zips } = folderDisk();
      const standaloneFile = 'D:\\backups\\championship.zip';
      zips.set(BACKUP_FILE, await backupOf(careerWith({})));
      zips.set(standaloneFile, await backupOf({ ...careerWith({}), kind: 'championship' }));

      await expect(store.readBackup(BACKUP_FILE, 'championship')).rejects.toMatchObject({ code: 'backup.isCareer' });
      await expect(store.readBackup(standaloneFile, 'career')).rejects.toMatchObject({ code: 'backup.isChampionship' });
    });

    it('refuses a zip holding no career that reads, and a file that is no zip', async () => {
      const { store } = await build({ closed: true });
      const { zips } = folderDisk();
      zips.set(BACKUP_FILE, await packZip([{ name: 'readme.txt', data: Buffer.from('hello') }]));
      zips.set('D:\\backups\\photo.zip', Buffer.from('not a zip at all, not even close'));

      await expect(store.readBackup(BACKUP_FILE, 'career')).rejects.toMatchObject({ code: 'backup.notCareer' });
      await expect(store.readBackup('D:\\backups\\photo.zip', 'career')).rejects.toMatchObject({ code: 'zip.unreadable' });
    });
  });

  describe('restore', () => {
    it('restores a career that is not here under its own id, its saves and results with it', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk();
      const career = careerWith({}, '2027-06-14');
      zips.set(BACKUP_FILE, await backupOf(career, {
        'saves/quicksave.json': JSON.stringify({
          version: 1, savedAt: '2027-06-01T10:00:00.000Z', date: '2027-06-01', state: stateOf(career),
        }),
      }));

      const restored = await store.restore(BACKUP_FILE, false);

      expect(restored.id).toBe(CAREER_ID);
      expect(restored.careers.map((one) => one.id)).toEqual([CAREER_ID]);
      expect([...files.keys()].sort()).toEqual([
        path.join(folderOf(), 'career.json'),
        path.join(folderOf(), 'results', '2027-03-07T10-00-00.json'),
        path.join(folderOf(), 'saves', 'quicksave.json'),
        path.join(folderOf(), 'state.json'),
      ].sort());
    });

    it('keeps both, the backup coming back as a career of its own that names its new id', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk([careerWith({})]);
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));

      const { id, careers } = await store.restore(BACKUP_FILE, false);
      const profile = JSON.parse(files.get(path.join(folderOf(id), 'career.json')) ?? '{}');

      expect(id).not.toBe(CAREER_ID);
      expect(profile.id).toBe(id);
      expect(careers.map((one) => one.id).sort()).toEqual([CAREER_ID, id].sort());
      expect(JSON.parse(files.get(path.join(folderOf(), 'state.json')) ?? '{}').date).toBe('2027-01-01');
    });

    // Fixed: replacing the career a page was showing left its saves panel on
    // the saves of the career it replaced, since its id had not changed.
    it('replaces the career here when asked, and says what its saves now are', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk([careerWith({})]);
      putSave(files, 'quicksave', careerWith({}));
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));
      const heard: string[][] = [];
      store.onSaves((saves) => heard.push(saves.saves.map((one) => one.id)));

      const { id } = await store.restore(BACKUP_FILE, true);

      expect(id).toBe(CAREER_ID);
      expect(JSON.parse(files.get(path.join(folderOf(), 'state.json')) ?? '{}').date).toBe('2027-06-14');
      // A save the backup did not hold goes with the career it replaced.
      expect(files.has(saveFile('quicksave'))).toBe(false);
      expect(heard).toEqual([[]]);
    });

    it('refuses to replace the career that is open, leaving it as it was', async () => {
      const { store } = await build({ career: careerWith({}) });
      const { files, zips } = folderDisk([careerWith({})]);
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));

      await expect(store.restore(BACKUP_FILE, true)).rejects.toMatchObject({ code: 'career.open' });
      expect(JSON.parse(files.get(path.join(folderOf(), 'state.json')) ?? '{}').date).toBe('2027-01-01');
    });

    it('gives a career whose id no folder could be named after a new one', async () => {
      const { store } = await build({ closed: true });
      const { zips } = folderDisk();
      zips.set(BACKUP_FILE, await backupOf({ ...careerWith({}), id: '../elsewhere' }));

      const { id } = await store.restore(BACKUP_FILE, false);

      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    });

    // Fixed: a failed swap used to leave the career replaced in a folder the
    // Careers list never reads, so it vanished.
    it('puts the career here back when the backup cannot be moved into its place', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk([careerWith({})]);
      zips.set(BACKUP_FILE, await backupOf(careerWith({}, '2027-06-14')));
      const move = jest.mocked(rename).getMockImplementation();
      jest.mocked(rename).mockImplementation(async (from, to) => {
        if (String(from).endsWith('.restoring')) throw errno('EPERM');
        await move?.(from, to);
      });

      await expect(store.restore(BACKUP_FILE, true)).rejects.toThrow('EPERM');
      expect(JSON.parse(files.get(path.join(folderOf(), 'state.json')) ?? '{}').date).toBe('2027-01-01');
      expect([...files.keys()].every((file) => !file.includes('.restoring') && !file.includes('.replaced'))).toBe(true);
    });

    it('leaves nothing half written when a file of the backup cannot be written', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk();
      zips.set(BACKUP_FILE, await backupOf(careerWith({})));
      const write = writeFileMock.getMockImplementation();
      writeFileMock.mockImplementation((async (file: unknown, data: unknown) => {
        if (String(file).endsWith('state.json')) throw errno('ENOSPC');
        await write?.(file as never, data as never);
      }) as typeof writeFile);

      await expect(store.restore(BACKUP_FILE, false)).rejects.toThrow('ENOSPC');
      expect(files.size).toBe(0);
    });

    it('restores nothing from a backup holding no career that reads', async () => {
      const { store } = await build({ closed: true });
      const { files, zips } = folderDisk();
      zips.set(BACKUP_FILE, await backupOf(careerWith({}), { 'career.json': '{"version":2}' }));

      await expect(store.restore(BACKUP_FILE, false)).rejects.toMatchObject({ code: 'backup.notCareer' });
      expect(files.size).toBe(0);
    });
  });

  describe('flush', () => {
    it('writes a pending change straight away', async () => {
      const { store } = await build();
      await store.enrol({ series: CUP.id, entry: 'main', car: { model: 'test_car' } });
      await store.flush();
      const written = lastWritten('state.json') as Career;

      expect(written.seasons[0].entries[0].series).toBe(CUP.id);
    });
  });
});
