import { describe, expect, it } from '@jest/globals';
import type { TFunction } from 'i18next';

import { Discipline, TeamBudget } from '../../../../../shared/types';
import type {
  Career, Championship, Mail, SeatOffer,
} from '../../../../../shared/types';
import {
  carModels,
  eventLink,
  feePerRound,
  folderOf,
  invitationRung,
  mailLink,
  offerEdition,
  offerLink,
  offerSenders,
  pageNumber,
  reviewLink,
  roundLink,
  runName,
  seasonBeforePrizes,
} from '../utils.ts';
import type { InboxItem } from '@/lib/inbox';
import { path } from '@/lib/routes';

/**
 * A translator that spells out the key and its parameters, so a test can see
 * which wording was asked for and with what.
 */
const t = ((key: string, params?: object) => (
  params ? `${key} ${JSON.stringify(params)}` : key
)) as unknown as TFunction;

/**
 * A career that has run to the season given.
 * @param seasons How many seasons it holds
 * @returns The career
 */
const career = (seasons: number): Career => ({
  seasons: Array.from({ length: seasons }, (_, index) => ({ index, entries: [] })),
} as unknown as Career);

/**
 * A mail of a season about the Monaco event's one round, or about nothing.
 * @param season Which season it arrived in
 * @param about Whether the season still holds the event
 * @returns The item
 */
const item = (season: number, about = true): InboxItem => ({
  mail: { id: 'invite:monaco', season } as Mail,
  status: 'awaiting',
  event: about ? { id: 'monaco 1967' } as Championship : null,
  draw: null,
  round: about ? { id: 'r1', name: 'Monaco', track: { id: 'monaco' } } : null,
  entry: null,
  seat: null,
  team: null,
  entered: null,
  offers: [],
});

/**
 * A team's seat in the cup's main class, as an offer's mail carries it.
 * @param overrides What to change about it
 * @returns The offer
 */
const seatOffer = (overrides: Partial<SeatOffer> = {}): SeatOffer => ({
  team: 'alpha',
  teamName: 'Alpha Racing',
  budget: TeamBudget.WORKS,
  entry: 'main',
  seat: 'main-2',
  car: { model: 'alpha_car' },
  pay: 'salary',
  amount: 20_000,
  feeCover: 1,
  prizeShare: 25,
  series: 'sunday cup',
  seriesName: 'Sunday Cup',
  season: 1,
  edition: 0,
  opener: '2027-06-06',
  rounds: 4,
  editions: 1,
  entryName: 'Main',
  ladder: { discipline: Discipline.TOURING, tier: 4 },
  fees: 8000,
  rent: 500,
  ...overrides,
});

/**
 * A seat offer's mail as the inbox reads it.
 * @param offers The offers it holds
 * @returns The item
 */
const offering = (offers: SeatOffer[]): InboxItem => ({
  ...item(1, false),
  mail: { id: 'offer:sunday cup:1.0', season: 1 } as Mail,
  offers,
});

/**
 * A career of two seasons, 2026 and 2027.
 */
const TWO_SEASONS = {
  seasons: [
    { index: 0, startDate: '2026-01-01', entries: [] },
    { index: 1, startDate: '2027-01-01', entries: [] },
  ],
} as unknown as Career;

describe('renderer/screens/inbox/utils', () => {
  describe('folderOf', () => {
    it('reads the folder a URL names', () => {
      expect(folderOf('all')).toBe('all');
      expect(folderOf('important')).toBe('important');
      expect(folderOf('unread')).toBe('unread');
      expect(folderOf('awaiting')).toBe('awaiting');
      expect(folderOf('invitation')).toBe('invitation');
    });

    // A hand-edited URL opens on All mail rather than on a folder listing nothing.
    it('opens on All mail for a URL naming no folder, or one there is not', () => {
      expect(folderOf(null)).toBe('all');
      expect(folderOf('')).toBe('all');
      expect(folderOf('spam')).toBe('all');
    });
  });

  describe('pageNumber', () => {
    it('reads the page a URL names', () => {
      expect(pageNumber('1')).toBe(1);
      expect(pageNumber('4')).toBe(4);
    });

    it('reads the first page for anything that is not a page', () => {
      expect(pageNumber(null)).toBe(1);
      expect(pageNumber('')).toBe(1);
      expect(pageNumber('0')).toBe(1);
      expect(pageNumber('-2')).toBe(1);
      expect(pageNumber('1.5')).toBe(1);
      expect(pageNumber('two')).toBe(1);
    });
  });

  describe('invitationRung', () => {
    const level = { [Discipline.SINGLE_SEATER]: 5 };
    const invited = {
      ...item(0),
      mail: { id: 'invite:monaco', season: 0, invitation: { series: 'monaco' } } as Mail,
      event: { id: 'monaco', entries: [{ id: 'f1', ladder: { discipline: Discipline.SINGLE_SEATER, tier: 1 } }] },
    } as unknown as InboxItem;

    /**
     * A career whose one season holds what the test gives it.
     * @param season What the season holds
     * @returns The career
     */
    const holding = (season: object): Career => (
      { level, seasons: [{ index: 0, entries: [], ...season }] } as unknown as Career
    );

    it('is the rung its entry keeps, once accepted', () => {
      const entries = [{ series: 'monaco', rung: 2 }, { series: 'monaco', historic: true, rung: 3 }];

      expect(invitationRung(holding({ entries }), invited)).toBe(3);
    });

    it('is the rung the invitation was decided on until then', () => {
      const historicEvents = [{ series: 'monaco', invitation: { rung: 4 } }];

      expect(invitationRung(holding({ historicEvents }), invited)).toBe(4);
    });

    it("is the career's own where the season holds neither", () => {
      expect(invitationRung(holding({}), invited)).toBe(5);
    });

    it('is none for an event the season no longer holds', () => {
      expect(invitationRung(holding({}), item(0, false))).toBeUndefined();
    });
  });

  describe('eventLink', () => {
    it("links the event's round in the season under way without naming it", () => {
      expect(eventLink(career(2), item(1))).toBe(path.event({ series: 'monaco 1967', round: 'r1' }));
      expect(eventLink(career(2), item(1))).toBe('/calendar/monaco%201967/r1');
    });

    it('names the season of a mail from a season gone by', () => {
      expect(eventLink(career(2), item(0))).toBe('/calendar/monaco%201967/r1?season=0');
    });

    it('links nothing when the season no longer holds the event', () => {
      expect(eventLink(career(1), item(0, false))).toBeNull();
    });
  });

  describe('mailLink', () => {
    const run = {
      series: 'cup', seriesName: 'Sunday Cup', season: 1, edition: 0, editions: 1,
    };

    /**
     * A mail about something other than an event.
     * @param over What it is about
     * @returns The item
     */
    const about = (over: object): InboxItem => ({
      ...item(1, false), mail: { id: 'mail', season: 1, ...over } as unknown as Mail,
    });

    it("opens an invitation's event, and nothing once the season has let it go", () => {
      expect(mailLink(career(2), item(1), t)).toEqual({
        to: path.event({ series: 'monaco 1967', round: 'r1' }), label: 'inbox.menu.open',
      });
      expect(mailLink(career(2), item(1, false), t)).toBeNull();
    });

    it("opens a seat offer's championship", () => {
      const offer = seatOffer();

      expect(mailLink(TWO_SEASONS, offering([offer]), t)).toEqual({
        to: offerLink(TWO_SEASONS, offer), label: 'inbox.offer.reply.open',
      });
    });

    it("opens the championship a team writes about, worded for its kind of news", () => {
      const to = offerLink(TWO_SEASONS, run);

      expect(mailLink(TWO_SEASONS, about({ notice: { ...run, kind: 'welcome' } }), t))
        .toEqual({ to, label: 'inbox.news.open.championship' });
      expect(mailLink(TWO_SEASONS, about({ notice: run }), t)).toEqual({ to, label: 'inbox.offer.reply.open' });
    });

    it("opens a debrief's round and a championship result's review", () => {
      const debrief = { ...run, round: 'r1' };

      expect(mailLink(TWO_SEASONS, about({ debrief }), t))
        .toEqual({ to: roundLink(TWO_SEASONS, debrief), label: 'inbox.news.open.round' });
      expect(mailLink(TWO_SEASONS, about({ results: run }), t))
        .toEqual({ to: reviewLink(run), label: 'inbox.news.open.review' });
    });

    it('opens the rating for a rung moved, and the championships for the market', () => {
      expect(mailLink(TWO_SEASONS, about({ rung: {} }), t)).toEqual({ to: path.rating(), label: 'home.rating.open' });
      expect(mailLink(TWO_SEASONS, about({ market: {} }), t))
        .toEqual({ to: path.championships(), label: 'nav.championships' });
    });
  });

  describe('carModels', () => {
    it("is an invitation's one car", () => {
      const invitation = {
        ...item(1),
        mail: {
          id: 'invite:monaco',
          season: 1,
          invitation: {
            series: 'monaco 1967', raceId: 'r1', entry: 'main', seat: 's', car: { model: 'lotus_49' },
          },
        } as Mail,
      };

      expect(carModels(invitation)).toEqual(['lotus_49']);
    });

    it("is every offer's car of a seat offer, in the order the mail holds them", () => {
      const offers = [seatOffer(), seatOffer({ team: 'beta', car: { model: 'beta_car', skin: 'blue' } })];

      expect(carModels(offering(offers))).toEqual(['alpha_car', 'beta_car']);
    });
  });

  describe('offerSenders', () => {
    it('names one or two teams in full', () => {
      expect(offerSenders([seatOffer()], t)).toBe('Alpha Racing');
      expect(offerSenders([seatOffer(), seatOffer({ team: 'beta', teamName: 'Beta Motorsport' })], t))
        .toBe('Alpha Racing, Beta Motorsport');
    });

    it('names the first two of more and says how many more there are', () => {
      const offers = ['Alpha Racing', 'Beta Motorsport', 'Gamma Garage', 'Delta Speed']
        .map((teamName) => seatOffer({ teamName }));

      expect(offerSenders(offers, t))
        .toBe(t('inbox.offers.more', { teams: 'Alpha Racing, Beta Motorsport', count: 2 }));
    });

    it('names a team offering in two classes once', () => {
      const offers = [seatOffer(), seatOffer({ entry: 'pro' }), seatOffer({ teamName: 'Beta Motorsport' })];

      expect(offerSenders(offers, t)).toBe('Alpha Racing, Beta Motorsport');
    });
  });

  describe('offerEdition', () => {
    it("names a once-a-year championship's edition by the year of its season", () => {
      expect(offerEdition(TWO_SEASONS, seatOffer(), t)).toBe(t('edition.year', { year: 2027 }));
    });

    it('names the half or quarter of a championship that runs more than once a year', () => {
      expect(offerEdition(TWO_SEASONS, seatOffer({ season: 0, edition: 1, editions: 2 }), t))
        .toBe(t('edition.half', { number: 2, year: 2026 }));
      expect(offerEdition(TWO_SEASONS, seatOffer({ edition: 3, editions: 4 }), t))
        .toBe(t('edition.quarter', { number: 4, year: 2027 }));
    });

    it('names nothing for a season the career does not hold', () => {
      expect(offerEdition(TWO_SEASONS, seatOffer({ season: 5 }), t)).toBe('');
    });
  });

  describe('roundLink', () => {
    const debrief = {
      series: 'sunday cup', round: 'r1', season: 1, edition: 0, editions: 1,
    };

    it("links the round's page without naming the season under way", () => {
      expect(roundLink(TWO_SEASONS, debrief)).toBe(path.event({ series: 'sunday cup', round: 'r1' }));
    });

    it('names a season gone by, and the edition of a championship that runs more than once', () => {
      expect(roundLink(TWO_SEASONS, { ...debrief, season: 0 }))
        .toBe(path.event({ series: 'sunday cup', round: 'r1' }, { season: 0 }));
      expect(roundLink(TWO_SEASONS, { ...debrief, edition: 1, editions: 2 }))
        .toBe(path.event({ series: 'sunday cup', round: 'r1' }, { edition: 1 }));
    });
  });

  describe('reviewLink', () => {
    it("links the edition's review", () => {
      expect(reviewLink({ series: 'sunday cup', season: 0, edition: 1 }))
        .toBe(path.championshipReview({ series: 'sunday cup', season: 0, edition: 1 }));
    });
  });

  describe('runName', () => {
    /**
     * A mail in a season, as the inbox lists it.
     * @param over What the mail holds
     * @returns The item
     */
    const newsItem = (over: Partial<Mail>): InboxItem => ({
      mail: {
        id: 'x', kind: 'debrief', season: 0, arrived: '2026-04-09', opened: false, ...over,
      },
      offers: [],
    } as unknown as InboxItem);

    it('names the run a debrief, a result or team news is about', () => {
      const run = {
        series: 'sunday cup', seriesName: 'Sunday Cup', season: 0, edition: 1, editions: 2,
      };

      expect(runName(TWO_SEASONS, newsItem({ debrief: run as never }), t)).toBe(t('edition.half', { number: 2, year: 2026 }));
      expect(runName(TWO_SEASONS, newsItem({ results: { ...run, season: 1, edition: 0, editions: 1 } as never }), t))
        .toBe(t('edition.year', { year: 2027 }));
    });

    it("names market news by its season's year, and nothing for mail about no run", () => {
      expect(runName(TWO_SEASONS, newsItem({ market: { seats: [] }, season: 1 }), t)).toBe('2027');
      expect(runName(TWO_SEASONS, newsItem({}), t)).toBe('');
    });
  });

  describe('offerLink', () => {
    it("links the championship's page without naming the season under way", () => {
      expect(offerLink(TWO_SEASONS, seatOffer())).toBe(path.championship({ id: 'sunday cup' }));
      expect(offerLink(TWO_SEASONS, seatOffer())).toBe('/championships/sunday%20cup');
    });

    it('names a season gone by, and the edition of a championship that runs more than once', () => {
      expect(offerLink(TWO_SEASONS, seatOffer({ season: 0 })))
        .toBe(path.championship({ id: 'sunday cup' }, { season: 0 }));
      expect(offerLink(TWO_SEASONS, seatOffer({ edition: 1, editions: 2 })))
        .toBe(path.championship({ id: 'sunday cup' }, { edition: 1 }));
    });
  });

  describe('feePerRound', () => {
    it("averages the edition's fees over its rounds, to the whole unit", () => {
      expect(feePerRound(seatOffer())).toBe(2000);
      expect(feePerRound(seatOffer({ fees: 1000, rounds: 3 }))).toBe(333);
    });

    it('comes to nothing for an edition with no rounds', () => {
      expect(feePerRound(seatOffer({ rounds: 0 }))).toBe(0);
    });
  });

  describe('seasonBeforePrizes', () => {
    it('is the salary a works seat pays', () => {
      expect(seasonBeforePrizes(seatOffer())).toBe(20_000);
    });

    it('is what a paid seat costs, as money going out', () => {
      expect(seasonBeforePrizes(seatOffer({ pay: 'seat', amount: 9000 }))).toBe(-9000);
    });

    it('is the share of the fees a free seat leaves the player', () => {
      expect(seasonBeforePrizes(seatOffer({ pay: 'free', amount: 0, feeCover: 0.5 }))).toBe(-4000);
    });

    // Fixed in review: a free seat with every fee covered read "-$0" under
    // Before prizes, being a negative zero.
    it('is exactly nothing for a free seat with every fee covered, never a negative zero', () => {
      expect(Object.is(seasonBeforePrizes(seatOffer({ pay: 'free', amount: 0, feeCover: 1 })), 0)).toBe(true);
    });
  });
});
