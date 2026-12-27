import { seat, team } from './utils.ts';
import {
  CarSpec, Climate, Discipline, Hemisphere, TeamBudget,
} from '../../../shared/types/index.ts';
import type { Championship, EventFormat } from '../../../shared/types/index.ts';
import { recommendedTrack } from '../../../shared/utils/recommended-tracks/index.ts';
import { SERIES_FORMAT_VERSION } from '../../series/index.ts';

/**
 * A grand prix event of 2017: three practices, the three-part knockout, and
 * the race.
 */
const EVENT: EventFormat = {
  id: 'grand-prix',
  name: 'Grand Prix',
  sessions: [
    { type: 'practice', name: 'Free practice 1', minutes: 90, day: 0 },
    { type: 'practice', name: 'Free practice 2', minutes: 90, day: 0 },
    { type: 'practice', name: 'Free practice 3', minutes: 60, day: 1 },
    { id: 'q1', type: 'qualify', name: 'Q1', minutes: 18, day: 1 },
    {
      id: 'q2',
      type: 'qualify',
      name: 'Q2',
      minutes: 15,
      day: 1,
      inherit: { from: 'q1', top: 15 },
    },
    {
      id: 'q3',
      type: 'qualify',
      name: 'Q3',
      minutes: 12,
      day: 1,
      inherit: { from: 'q2', top: 10 },
    },
    { id: 'grand-prix', type: 'race', name: 'Grand Prix', distance: 305, day: 2, inherit: { from: 'q3' } },
  ],
};

/**
 * Formula 1, 2017 - the wider, faster cars, and Lewis Hamilton's fourth title.
 *
 * The real entry list on the 2017 spec - the Ferrari 70th pack's SF70H and
 * RSS's Formula Hybrid 2017, either of which fields the grid on its own - with
 * every seat in whichever of it is installed. Nineteen of twenty rounds at
 * their real distances; Barcelona runs the layout with its final chicane, and
 * where a circuit has changed since, the laps cover the real race's distance.
 * Sochi is not in Assetto Corsa.
 *
 * Qualifying is the three-part knockout, 20 cars cut to 15 and
 * then to 10. Points are 25-18-15-12-10-8-6-4-2-1.
 *
 * Source: https://en.wikipedia.org/wiki/2017_Formula_One_World_Championship
 */
export const FORMULA_1_2017: Championship = {
  version: SERIES_FORMAT_VERSION,
  id: 'formula-1-2017',
  name: 'Formula 1 2017',
  description: {
    en: 'The first season of the wider, faster cars, with the real entry list and nineteen of its '
      + 'grands prix at their real distances. It runs on the Ferrari 70th pack\'s SF70H or RSS\'s '
      + 'Formula Hybrid 2017, whichever you own.',
    uk: 'Перший сезон ширших і швидших машин зі справжнім списком учасників і дев\'ятнадцятьма '
      + 'гран-прі на справжніх дистанціях. Він проходить на SF70H з пакета Ferrari 70th або на '
      + 'Formula Hybrid 2017 від RSS, залежно від того, що у вас є.',
  },
  teams: [
    team('mercedes', 'Mercedes AMG Petronas', 'DEU', TeamBudget.WORKS),
    team('ferrari', 'Scuderia Ferrari', 'ITA', TeamBudget.WORKS),
    team('red-bull', 'Red Bull Racing', 'AUT', TeamBudget.WORKS),
    team('force-india', 'Sahara Force India', 'IND', TeamBudget.INDEPENDENT),
    team('williams', 'Williams Martini Racing', 'GBR', TeamBudget.INDEPENDENT),
    team('mclaren', 'McLaren Honda', 'GBR', TeamBudget.WORKS),
    team('toro-rosso', 'Scuderia Toro Rosso', 'ITA', TeamBudget.INDEPENDENT),
    team('haas', 'Haas F1 Team', 'USA', TeamBudget.INDEPENDENT),
    team('renault', 'Renault Sport F1 Team', 'FRA', TeamBudget.WORKS),
    team('sauber', 'Sauber F1 Team', 'CHE', TeamBudget.PRIVATEER),
  ],
  entries: [
    {
      id: 'formula-1',
      name: 'Formula 1',
      ladder: { discipline: Discipline.SINGLE_SEATER, tier: 1 },
      // In the order the season finished.
      seats: [
        seat('mercedes-hamilton', 'mercedes', 'Lewis Hamilton', 'GBR'),
        seat('ferrari-vettel', 'ferrari', 'Sebastian Vettel', 'DEU'),
        seat('mercedes-bottas', 'mercedes', 'Valtteri Bottas', 'FIN'),
        seat('ferrari-raikkonen', 'ferrari', 'Kimi Räikkönen', 'FIN'),
        seat('red-bull-ricciardo', 'red-bull', 'Daniel Ricciardo', 'AUS'),
        seat('red-bull-verstappen', 'red-bull', 'Max Verstappen', 'NLD'),
        seat('force-india-perez', 'force-india', 'Sergio Pérez', 'MEX'),
        seat('force-india-ocon', 'force-india', 'Esteban Ocon', 'FRA'),
        seat('toro-rosso-sainz', 'toro-rosso', 'Carlos Sainz', 'ESP'),
        seat('renault-hulkenberg', 'renault', 'Nico Hülkenberg', 'DEU'),
        seat('williams-massa', 'williams', 'Felipe Massa', 'BRA'),
        seat('williams-stroll', 'williams', 'Lance Stroll', 'CAN'),
        seat('haas-grosjean', 'haas', 'Romain Grosjean', 'FRA'),
        seat('haas-magnussen', 'haas', 'Kevin Magnussen', 'DNK'),
        seat('mclaren-alonso', 'mclaren', 'Fernando Alonso', 'ESP'),
        seat('mclaren-vandoorne', 'mclaren', 'Stoffel Vandoorne', 'BEL'),
        seat('renault-palmer', 'renault', 'Jolyon Palmer', 'GBR'),
        seat('sauber-wehrlein', 'sauber', 'Pascal Wehrlein', 'DEU'),
        seat('toro-rosso-kvyat', 'toro-rosso', 'Daniil Kvyat', 'RUS'),
        seat('sauber-ericsson', 'sauber', 'Marcus Ericsson', 'SWE'),
      ],
      eligibility: { kind: 'spec', spec: CarSpec.FORMULA_1_2017 },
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
    {
      id: 'china',
      name: 'Chinese Grand Prix',
      track: recommendedTrack('shanghai/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'bahrain',
      name: 'Bahrain Grand Prix',
      track: recommendedTrack('bahrain/gp'),
      climate: Climate.ARID,
    },
    { id: 'spain', name: 'Spanish Grand Prix', track: recommendedTrack('barcelona/gp-2007') },
    {
      id: 'monaco',
      name: 'Monaco Grand Prix',
      track: recommendedTrack('monaco/gp'),
      sessionLengths: [{ session: 'grand-prix', laps: 78 }],
      climate: Climate.MEDITERRANEAN,
    },
    {
      id: 'canada',
      name: 'Canadian Grand Prix',
      track: recommendedTrack('montreal/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'baku',
      name: 'Azerbaijan Grand Prix',
      track: recommendedTrack('baku/gp'),
      climate: Climate.ARID,
    },
    {
      id: 'austria',
      name: 'Austrian Grand Prix',
      track: recommendedTrack('red-bull-ring/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'britain',
      name: 'British Grand Prix',
      track: recommendedTrack('silverstone/gp'),
      sessionLengths: [{ session: 'grand-prix', laps: 51 }],
      climate: Climate.OCEANIC,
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
      id: 'marina-bay',
      name: 'Singapore Grand Prix',
      track: recommendedTrack('marina-bay/gp-2008'),
      climate: Climate.TEMPERATE,
    },
    { id: 'malaysia', name: 'Malaysian Grand Prix', track: recommendedTrack('sepang/gp'), climate: Climate.TEMPERATE },
    {
      id: 'suzuka',
      name: 'Japanese Grand Prix',
      track: recommendedTrack('suzuka/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'united-states',
      name: 'United States Grand Prix',
      track: recommendedTrack('cota/gp'),
      climate: Climate.TEMPERATE,
    },
    {
      id: 'mexico-city',
      name: 'Mexican Grand Prix',
      track: recommendedTrack('mexico-city/gp'),
      // VRC's Mexico reports a 2.6 km lap for the 4.3 km circuit.
      sessionLengths: [{ session: 'grand-prix', laps: 71 }],
      climate: Climate.TEMPERATE,
    },
    {
      id: 'brazil',
      name: 'Brazilian Grand Prix',
      track: recommendedTrack('interlagos/gp'),
      climate: Climate.TEMPERATE,
      hemisphere: Hemisphere.SOUTH,
    },
    {
      id: 'abu-dhabi',
      name: 'Abu Dhabi Grand Prix',
      track: recommendedTrack('yas-marina/gp'),
      climate: Climate.ARID,
    },
  ],
  pointsSystems: [
    { id: 'race', name: 'Championship points', positions: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] },
  ],
  defaultPointsSystem: 'race',
  grid: { aggression: 10 },
  generatedWeather: { climate: Climate.MEDITERRANEAN },
  regulations: {
    assists: { tyreWear: 1, fuelRate: 1, tyreBlankets: true },
    penalties: true,
    jumpStartPenalty: 'drive-through',
  },
  entryFee: 25000,
  prizes: {
    positions: [100000, 70000, 50000, 36000, 27000, 20000, 15000, 10000, 6000, 3000],
    standings: [700000, 420000, 280000, 180000, 120000],
  },
};
