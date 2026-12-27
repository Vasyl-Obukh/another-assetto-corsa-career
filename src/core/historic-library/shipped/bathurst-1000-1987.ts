import { Climate, Discipline, Hemisphere, TeamBudget } from '../../../shared/types/index.ts';
import type { Championship } from '../../../shared/types/index.ts';
import { recommendedTrack } from '../../../shared/utils/recommended-tracks/index.ts';
import { SERIES_FORMAT_VERSION } from '../../series/index.ts';
import { seat, team } from '../../series-library/index.ts';

/**
 * Bathurst 1000 1987, as a historic event of its own.
 */
export const BATHURST_1000_1987: Championship = {
  version: SERIES_FORMAT_VERSION,
  id: 'bathurst-1000-1987',
  name: 'Bathurst 1000 1987',
  description: {
    en: 'A thousand kilometres round Mount Panorama with the touring cars of the world championship.',
    uk: 'Тисяча кілометрів трасою Маунт-Панорама з туринговими машинами чемпіонату світу.',
  },
  teams: [
    team('schwaben', 'Schwaben Tourenwagen', 'DEU', TeamBudget.WORKS),
    team('bologna', 'Squadra Petronio', 'ITA', TeamBudget.WORKS),
    team('linz', 'Donau Motorsport', 'AUT', TeamBudget.INDEPENDENT),
    team('ardennes', 'Écurie Francorchamps', 'BEL', TeamBudget.INDEPENDENT),
    team('castilla', 'Castilla Competición', 'ESP', TeamBudget.PRIVATEER),
    team('brands', 'Kentish Saloon Racing', 'GBR', TeamBudget.PRIVATEER),
  ],
  entries: [
    {
      id: 'division-2',
      name: 'Division 2',
      ladder: {
        discipline: Discipline.TOURING,
        tier: 3,
      },
      seats: [
        seat('sch-1', 'schwaben', 'Albrecht Heigl', 'DEU'),
        seat('sch-2', 'schwaben', 'Wolfgang Kutscher', 'DEU'),
        seat('sch-3', 'schwaben', 'Rainer Lüttgens', 'DEU'),
        seat('bol-1', 'bologna', 'Roberto Castagnoli', 'ITA'),
        seat('bol-2', 'bologna', 'Emanuele Bottazzi', 'ITA'),
        seat('bol-3', 'bologna', 'Gianfranco Brancaleoni', 'ITA'),
        seat('lin-1', 'linz', 'Franz Haslinger', 'AUT'),
        seat('lin-2', 'linz', 'Gerold Pichlmayr', 'AUT'),
        seat('ard-1', 'ardennes', 'Eric Van Damme', 'BEL'),
        seat('ard-2', 'ardennes', 'Didier Lambrechts', 'BEL'),
        seat('cas-1', 'castilla', 'Luis Pérez-Sanz', 'ESP'),
        seat('cas-2', 'castilla', 'Carlos Villalobos', 'ESP'),
        seat('bra-1', 'brands', 'Gordon Pettifer', 'GBR'),
        seat('bra-2', 'brands', 'Ian Kilbride', 'GBR'),
      ],
      eligibility: {
        kind: 'cars',
        cars: ['bmw_m3_e30_gra'],
      },
    },
  ],
  eventFormats: [
    {
      id: 'bathurst-1000',
      name: '1000 km (Bathurst)',
      sessions: [
        {
          type: 'practice',
          name: 'Free practice',
          minutes: 90,
          day: 0,
        },
        {
          type: 'qualify',
          name: 'Qualifying',
          minutes: 60,
          day: 1,
        },
        {
          type: 'race',
          name: 'Bathurst 1000',
          laps: 161,
          day: 2,
        },
      ],
    },
  ],
  defaultEventFormat: 'bathurst-1000',
  rounds: [
    {
      id: 'event',
      name: 'Bathurst 1000 1987',
      track: recommendedTrack('bathurst/full'),
      climate: Climate.TEMPERATE,
      hemisphere: Hemisphere.SOUTH,
    },
  ],
  pointsSystems: [
    {
      id: 'none',
      name: 'No points',
      positions: [],
    },
  ],
  defaultPointsSystem: 'none',
  grid: {
    aggression: 10,
  },
  generatedWeather: {
    climate: Climate.MEDITERRANEAN,
  },
  regulations: {
    assists: {
      tyreWear: 1,
      fuelRate: 1,
      tyreBlankets: false,
    },
    penalties: true,
    jumpStartPenalty: 'drive-through',
  },
  entryFee: 1400,
  prizes: {
    positions: [14000, 9500, 7000, 5200, 4000, 3000, 2200, 1600, 1100, 600],
  },
};
