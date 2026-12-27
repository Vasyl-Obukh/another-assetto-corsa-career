import { seat, team } from './utils.ts';
import {
  CarSpec, Climate, Discipline, Hemisphere, TeamBudget,
} from '../../../shared/types/index.ts';
import type { Championship, EventFormat } from '../../../shared/types/index.ts';
import { recommendedTrack } from '../../../shared/utils/recommended-tracks/index.ts';
import { SERIES_FORMAT_VERSION } from '../../series/index.ts';

/**
 * A grand prix event of 2004: two practices, a Saturday practice, one-lap
 * qualifying - one hour here, since a grid is set from one session - and the
 * race.
 */
const EVENT: EventFormat = {
  id: 'grand-prix',
  name: 'Grand Prix',
  sessions: [
    { type: 'practice', name: 'Free practice 1', minutes: 60, day: 0 },
    { type: 'practice', name: 'Free practice 2', minutes: 60, day: 0 },
    { type: 'practice', name: 'Free practice 3', minutes: 45, day: 1 },
    { type: 'qualify', name: 'Qualifying', minutes: 60, day: 1 },
    { id: 'grand-prix', type: 'race', name: 'Grand Prix', distance: 305, day: 2 },
  ],
};

/**
 * Formula 1, 2004 - the Ferrari F2004's season, thirteen wins from eighteen.
 *
 * The real entry list on the 2004 spec, which is the Ferrari 70th pack's F2004
 * and nothing else, so every seat drives one. All eighteen rounds at their
 * real distances, from Melbourne to Interlagos; Barcelona runs the layout
 * without its later chicane, and where a circuit has changed since, the laps
 * cover the real race's distance.
 *
 * Points are 10-8-6-5-4-3-2-1.
 *
 * Source: https://en.wikipedia.org/wiki/2004_Formula_One_World_Championship
 */
export const FORMULA_1_2004: Championship = {
  version: SERIES_FORMAT_VERSION,
  id: 'formula-1-2004',
  name: 'Formula 1 2004',
  description: {
    en: 'The Ferrari F2004\'s season, with the real entry list in the F2004 and all eighteen of '
      + 'its grands prix at their real distances.',
    uk: 'Сезон Ferrari F2004 зі справжнім списком учасників на F2004 і всіма вісімнадцятьма '
      + 'гран-прі на справжніх дистанціях.',
  },
  teams: [
    team('ferrari', 'Scuderia Ferrari Marlboro', 'ITA', TeamBudget.WORKS),
    team('bar', 'Lucky Strike BAR Honda', 'GBR', TeamBudget.WORKS),
    team('renault', 'Mild Seven Renault F1 Team', 'FRA', TeamBudget.WORKS),
    team('williams', 'BMW WilliamsF1 Team', 'GBR', TeamBudget.WORKS),
    team('mclaren', 'West McLaren Mercedes', 'GBR', TeamBudget.WORKS),
    team('sauber', 'Sauber Petronas', 'CHE', TeamBudget.INDEPENDENT),
    team('jaguar', 'Jaguar Racing', 'GBR', TeamBudget.INDEPENDENT),
    team('toyota', 'Panasonic Toyota Racing', 'JPN', TeamBudget.WORKS),
    team('jordan', 'Jordan Ford', 'IRL', TeamBudget.PRIVATEER),
    team('minardi', 'Minardi Cosworth', 'ITA', TeamBudget.PRIVATEER),
  ],
  entries: [
    {
      id: 'formula-1',
      name: 'Formula 1',
      ladder: { discipline: Discipline.SINGLE_SEATER, tier: 1 },
      // In the order the season finished.
      seats: [
        seat('fer-schumacher', 'ferrari', 'Michael Schumacher', 'DEU'),
        seat('fer-barrichello', 'ferrari', 'Rubens Barrichello', 'BRA'),
        seat('bar-button', 'bar', 'Jenson Button', 'GBR'),
        seat('ren-alonso', 'renault', 'Fernando Alonso', 'ESP'),
        seat('wil-montoya', 'williams', 'Juan Pablo Montoya', 'COL'),
        seat('ren-trulli', 'renault', 'Jarno Trulli', 'ITA'),
        seat('mcl-raikkonen', 'mclaren', 'Kimi Räikkönen', 'FIN'),
        seat('bar-sato', 'bar', 'Takuma Sato', 'JPN'),
        seat('wil-schumacher', 'williams', 'Ralf Schumacher', 'DEU'),
        seat('mcl-coulthard', 'mclaren', 'David Coulthard', 'GBR'),
        seat('sau-fisichella', 'sauber', 'Giancarlo Fisichella', 'ITA'),
        seat('sau-massa', 'sauber', 'Felipe Massa', 'BRA'),
        seat('jag-webber', 'jaguar', 'Mark Webber', 'AUS'),
        seat('toy-panis', 'toyota', 'Olivier Panis', 'FRA'),
        seat('toy-da-matta', 'toyota', 'Cristiano da Matta', 'BRA'),
        seat('jag-klien', 'jaguar', 'Christian Klien', 'AUT'),
        seat('jor-heidfeld', 'jordan', 'Nick Heidfeld', 'DEU'),
        seat('jor-pantano', 'jordan', 'Giorgio Pantano', 'ITA'),
        seat('min-baumgartner', 'minardi', 'Zsolt Baumgartner', 'HUN'),
        seat('min-bruni', 'minardi', 'Gianmaria Bruni', 'ITA'),
      ],
      eligibility: { kind: 'spec', spec: CarSpec.FORMULA_1_2004 },
    },
  ],
  eventFormats: [EVENT],
  defaultEventFormat: 'grand-prix',
  rounds: [
    {
      id: 'albert-park',
      name: 'Australian Grand Prix',
      track: recommendedTrack('albert-park/gp'),
      climate: Climate.TEMPERATE,
      hemisphere: Hemisphere.SOUTH,
    },
    { id: 'malaysia', name: 'Malaysian Grand Prix', track: recommendedTrack('sepang/gp'), climate: Climate.TEMPERATE },
    {
      id: 'bahrain',
      name: 'Bahrain Grand Prix',
      track: recommendedTrack('bahrain/gp'),
      climate: Climate.ARID,
    },
    {
      id: 'san-marino',
      name: 'San Marino Grand Prix',
      track: recommendedTrack('imola/gp'),
      sessionLengths: [{ session: 'grand-prix', laps: 62 }],
    },
    {
      id: 'spain',
      name: 'Spanish Grand Prix',
      track: recommendedTrack('barcelona/moto'),
      sessionLengths: [{ session: 'grand-prix', laps: 66 }],
    },
    {
      id: 'monaco',
      name: 'Monaco Grand Prix',
      track: recommendedTrack('monaco/gp'),
      sessionLengths: [{ session: 'grand-prix', laps: 77 }],
      climate: Climate.MEDITERRANEAN,
    },
    {
      id: 'europe',
      name: 'European Grand Prix',
      track: recommendedTrack('nurburgring/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'canada',
      name: 'Canadian Grand Prix',
      track: recommendedTrack('montreal/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'indianapolis',
      name: 'United States Grand Prix',
      track: recommendedTrack('indianapolis/road'),
      climate: Climate.TEMPERATE,
    },
    { id: 'france', name: 'French Grand Prix', track: recommendedTrack('magny-cours/gp'), climate: Climate.TEMPERATE },
    {
      id: 'britain',
      name: 'British Grand Prix',
      track: recommendedTrack('silverstone/gp'),
      climate: Climate.OCEANIC,
    },
    {
      id: 'hockenheim',
      name: 'German Grand Prix',
      track: recommendedTrack('hockenheim/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'hungary',
      name: 'Hungarian Grand Prix',
      track: recommendedTrack('hungaroring/gp'),
      climate: Climate.TEMPERATE,
    },
    { id: 'belgium', name: 'Belgian Grand Prix', track: recommendedTrack('spa/gp'), climate: Climate.OCEANIC },
    { id: 'italy', name: 'Italian Grand Prix', track: recommendedTrack('monza/gp') },
    {
      id: 'china',
      name: 'Chinese Grand Prix',
      track: recommendedTrack('shanghai/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'suzuka',
      name: 'Japanese Grand Prix',
      track: recommendedTrack('suzuka/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'brazil',
      name: 'Brazilian Grand Prix',
      track: recommendedTrack('interlagos/gp'),
      climate: Climate.TEMPERATE,
      hemisphere: Hemisphere.SOUTH,
    },
  ],
  pointsSystems: [
    { id: 'race', name: 'Championship points', positions: [10, 8, 6, 5, 4, 3, 2, 1] },
  ],
  defaultPointsSystem: 'race',
  grid: { aggression: 5 },
  generatedWeather: { climate: Climate.MEDITERRANEAN },
  regulations: {
    assists: { tyreWear: 1, fuelRate: 1, tyreBlankets: true },
    penalties: true,
    jumpStartPenalty: 'drive-through',
  },
  entryFee: 22500,
  prizes: {
    positions: [90000, 60000, 42000, 30000, 22000, 16000, 12000, 8000],
    standings: [600000, 360000, 240000, 160000, 100000],
  },
};
