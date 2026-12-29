import { ArrowRightIcon, BriefcaseIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { PathParam } from 'react-router';
import {
  Link, useLocation, useNavigate, useParams, useSearchParams,
} from 'react-router';

import { ClassRow } from './ClassRow.tsx';
import { CONTRACT_NOTE, DETAIL_TABS, UNDERLINE_TAB } from './constants.ts';
import { ContractCard } from './ContractCard.tsx';
import { DetailSkeleton } from './DetailSkeleton.tsx';
import { DetailSummary } from './DetailSummary.tsx';
import { EditionSwitcher } from './EditionSwitcher.tsx';
import { EnterChampionship } from './EnterChampionship.tsx';
import { OfferNote } from './OfferNote.tsx';
import { RoundTable } from './RoundTable.tsx';
import { SeasonClutch } from './SeasonClutch.tsx';
import { SeasonRain } from './SeasonRain.tsx';
import { SeasonRules } from './SeasonRules.tsx';
import { SeasonStrength } from './SeasonStrength.tsx';
import { SeasonSummary } from './SeasonSummary.tsx';
import { SeatOfferList } from './SeatOfferList.tsx';
import { StandaloneBanner } from './StandaloneBanner.tsx';
import { StandingsSection } from './StandingsSection.tsx';
import type { DetailTab, NextRound } from './types.ts';
import { editionOffers, enterHintOf, entryAvailability, shownRun } from './utils.ts';
import { activeContract, offerDay } from '../../../../shared/utils/contracts';
import { editionOver, editionsOf, seasonYear } from '../../../../shared/utils/editions';
import { prizeSpeed } from '../../../../shared/utils/prizes';
import { seatRaceableIn } from '../../../../shared/utils/round-availability';
import { standaloneEntry, standaloneStanding } from '../../../../shared/utils/standalone';
import { rainAllowed } from '../../../../shared/utils/wet-weather';
import { useSlot } from '@/app';
import {
  Callout, ErrorCard, ResultCell, ScreenBody, ScreenHeader, SkipRoundDialog,
} from '@/components';
import { Button } from '@/components/ui/button.tsx';
import {
  Tabs, TabsContent, TabsList, TabsTrigger,
} from '@/components/ui/tabs.tsx';
import {
  useCareer, useChampionship, useChampionshipResults, usePageName, useSeasonListing, useSeriesCommands, useSkipRound,
} from '@/hooks';
import { usePlayerName } from '@/hooks';
import { editionName } from '@/lib/edition-names';
import {
  DETAIL_TAB_PARAM, linkRun, path, ROUTE, RUN_PARAM, runOf,
} from '@/lib/routes';
import { seasonResults } from '@/lib/season-results';
import { cn } from '@/lib/utils.ts';

interface ChampionshipDetailProps {
  /**
   * Whether the page manages the championship, as the settings tab opens it:
   * the whole menu and the switch, and nothing that races a round.
   */
  manage?: boolean;
  /**
   * Whether the page is the open standalone championship's own, which is its
   * home: the championship it races rather than the one the URL names, headed
   * by where it stands rather than by Back.
   */
  standalone?: boolean;
}

// Read-only either way: every change is made in the editor the menu opens.
export const ChampionshipDetail = ({ manage = false, standalone = false }: ChampionshipDetailProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams<PathParam<typeof ROUTE.championship>>();
  const slot = useSlot().career;
  const own = standalone && slot ? standaloneEntry(slot) : null;
  const standing = standalone && slot ? standaloneStanding(slot) : null;
  const id = own?.series ?? params.id ?? '';
  const championship = useChampionship(id);
  // The open tab lives in the URL, so Back from a round returns to it - and so
  // does the run, for an earlier season or one edition of several.
  const [search, setSearch] = useSearchParams();
  const asked = manage ? {} : runOf(search);
  const results = useChampionshipResults(id, asked);
  const commands = useSeriesCommands();
  const skip = useSkipRound(path.championship({ id }, asked));
  // The season this championship is being raced in, when the career has entered
  // it: what dates its rounds and what its standings are. The settings tab
  // manages the library rather than running a season in it, so it never shows.
  const career = useCareer();
  // A class and car a link asked the Enter panel to start from.
  const hint = enterHintOf(useLocation().state);

  const {
    season, closed, edition, entered,
  } = shownRun(career.career, id, asked, results.results?.edition, manage);
  // An edition entered shows the season's own copy, which is what it races.
  const raced = useSeasonListing(manage ? null : entered, championship.listing);
  const { listing } = raced;
  const loading = championship.loading || raced.loading;
  const editions = listing ? editionsOf(listing.series) : 1;
  const run = season && edition !== undefined
    ? linkRun({ season: season.index, edition }, career.career?.seasons.at(-1)?.index, editions)
    : {};
  /**
   * A round of the championship as the page points at it.
   * @param event The round's day, and what of it has run
   * @param event.round The round's id
   * @param event.date Its race day
   * @param event.sessions What of it has run, where the career is in it
   * @returns The round, numbered, or undefined for one the championship lacks
   */
  const pointAt = (event: { round: string; date: string; sessions?: readonly unknown[] }): NextRound | undefined => {
    const rounds = listing?.series.rounds ?? [];
    const at = rounds.findIndex((round) => round.id === event.round);

    return at < 0 ? undefined : {
      round: rounds[at], number: at + 1, date: event.date, underway: (event.sessions?.length ?? 0) > 0,
    };
  };
  // An edition entered dates its own rounds; one that is not is on the calendar
  // all the same, which covers the current season alone.
  const dated = !manage && slot !== null && (entered !== null || !closed);
  const planned = entered?.events ?? career.calendar?.events.filter((one) => (
    one.series === id && (one.edition === edition || editions === 1)
  )) ?? [];
  const dates = dated ? new Map(planned.map((one) => [one.round, one.date])) : null;
  const live = !manage && !closed;
  const ahead = live && entered ? entered.events.filter((one) => one.status === 'scheduled') : [];
  // In a career, its own next round the install can race, past any it cannot;
  // otherwise the next one still to come on the calendar, since that round's
  // page is where the championship is entered.
  const clock = career.calendar?.date;
  const raceable = ahead.find((one) => !listing || !entered
    || seatRaceableIn(listing.availability, one.round, entered.entry, entered.car.model));
  const upcoming = entered ? raceable : career.calendar?.events.find((one) => (
    one.series === id
    && (edition === undefined || one.edition === edition)
    && clock !== undefined
    && one.date >= clock
  ));
  const next = live && upcoming ? pointAt(upcoming) : undefined;
  // The rounds still to come that cannot be raced before it - or, with none to
  // race, every round left.
  const stuck = (raceable ? ahead.slice(0, ahead.indexOf(raceable)) : ahead).flatMap((one) => pointAt(one) ?? []);
  // Back with nowhere earlier to return to leads to the list each is opened
  // from: a championship on the settings tab may be switched off, and then the
  // Championships page does not list it.
  const back = manage
    ? { to: path.settingsChampionships(), label: t('back.settingsChampionships') }
    : { to: path.championships(), label: t('back.championships') };
  usePageName(listing?.series.name ?? null);
  // One card rather than two, as on the settings tab.
  const error = championship.error ?? commands.error ?? skip.error;
  // The table carries the name the championship's document gave the seat, so
  // the player's own is laid over it wherever they are listed.
  const playerName = usePlayerName();
  const openRound = manage
    ? undefined
    : (round: string) => { void navigate(path.event({ series: id, round }, run)); };

  // The settings tab manages the library and races nothing, so it has no
  // standings to show.
  const tabs = manage ? DETAIL_TABS.filter((one) => one !== 'standings') : DETAIL_TABS;
  const wanted = search.get(DETAIL_TAB_PARAM);
  const tab: DetailTab = tabs.find((one) => one === wanted) ?? 'rounds';
  const openTab = (picked: DetailTab): void => {
    const query = new URLSearchParams(search);
    if (picked === 'rounds') query.delete(DETAIL_TAB_PARAM);
    else query.set(DETAIL_TAB_PARAM, picked);
    setSearch(query, { replace: true });
  };
  const openEdition = (picked: number): void => {
    const query = new URLSearchParams(search);
    query.set(RUN_PARAM.edition, String(picked));
    setSearch(query, { replace: true });
  };
  const named = season && edition !== undefined
    ? editionName({ year: seasonYear(season), edition, editions }, t)
    : null;
  const reviewable = entered && season && career.career && editionOver(entered, career.career.date);
  // An edition still being raced takes a step; one gone by, given up on or
  // run to its end races nothing more.
  const adjustable = !manage && entered !== null && !closed && !entered.withdrawn
    && entered.events.some((one) => one.status === 'scheduled');
  const table = useMemo(
    () => (results.results && !manage ? seasonResults(results.results) : null),
    [results.results, manage],
  );
  // The contract an edition entered is raced under, and the seats teams offer in
  // one not entered yet - and when they go out, while they have not.
  const contract = !manage && entered && !entered.withdrawn ? activeContract(entered) : null;
  const offers = !manage && !entered && career.career && season && edition !== undefined
    ? editionOffers(career.career, season.index, id, edition)
    : null;
  const waiting = offers?.offers?.length ?? 0;
  const offersDay = !manage && !entered && next?.number === 1 && career.career?.kind === 'career'
    && season && edition !== undefined && !season.offersDrawn?.includes(`${id}:${edition}`)
    && clock !== undefined && offerDay(next.date) > clock
    ? offerDay(next.date)
    : null;
  const mine = table?.classes.find((one) => one.entry === results.results?.playerEntry) ?? table?.classes[0];
  const player = mine?.drivers.find((row) => row.player);
  const mixed = new Set(listing?.series.entries.map((one) => one.ladder.discipline)).size > 1;

  return (
    <ScreenBody className={cn('flex flex-col gap-4 pb-8', own && 'pt-6')}>
      {own && standing && slot ? (
        <StandaloneBanner
          entry={own}
          standing={standing}
          year={seasonYear(slot)}
          next={next}
          stuck={stuck}
          busy={skip.busy}
          onOpen={(round) => openRound?.(round)}
          onSkip={(round) => skip.ask({ series: id, round, edition: own.edition })}
        />
      ) : <ScreenHeader back={back} />}

      {error ? (
        <ErrorCard
          error={error}
          onDismiss={() => { championship.dismissError(); commands.dismissError(); skip.dismissError(); }}
        />
      ) : null}

      {/* The career is usually read already, from Home, and then the page
          takes its own shape before the championship arrives; until then it
          takes a not-entered one. */}
      {loading ? (
        <DetailSkeleton
          entered={entered !== null}
          dated={dated}
          enterable={!manage && entered === null}
          manage={manage}
          strength={adjustable}
          tab={tab}
        />
      ) : null}

      {!loading && listing === null && !championship.error ? (
        <p className="text-sm text-muted-foreground">{t('championships.notFound')}</p>
      ) : null}

      {listing ? (
        <div className="grid items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
          {/* Stays put while the page scrolls, below the pinned Back, and
              scrolls itself once a long standings table outgrows the window. */}
          <aside className="flex flex-col gap-4 lg:sticky lg:top-16 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto">
            <DetailSummary
              listing={listing}
              manage={manage}
              commands={commands}
              onDeleted={() => navigate(back.to, { replace: true })}
              entered={entered}
              // A standalone championship's banner already leads with it.
              next={entered && !own ? next : undefined}
              onOpen={openRound}
            />
            {reviewable && season && entered ? (
              <Button asChild>
                <Link to={path.championshipReview({ series: id, season: season.index, edition: entered.edition })}>
                  {t('championships.detail.review')}
                  <ArrowRightIcon />
                </Link>
              </Button>
            ) : null}
            {contract && entered && season && career.career ? (
              <ContractCard
                career={career.career}
                season={season}
                entry={entered}
                contract={contract}
                live={live && entered.events.some((one) => one.status === 'scheduled')}
                busy={career.busy}
                onTerminate={() => { void career.terminate(id, entered.entry, entered.edition); }}
              />
            ) : null}
            {/* Teams' seats come first, read beside racing it on the player's
                own - which the round page's own panel enters, set at the round
                entering starts from. */}
            {offers ? <SeatOfferList mail={offers} /> : null}
            {!manage && !entered && next ? (
              <EnterChampionship
                series={id}
                round={next.round.id}
                edition={edition}
                hint={hint}
                note={waiting > 0 || offersDay ? <OfferNote waiting={waiting} day={offersDay} /> : null}
              />
            ) : null}
            {adjustable && entered ? (
              <SeasonStrength
                entry={entered}
                edition={named}
                run={run}
                onChange={(step) => { void career.setStrength(id, entered.edition, step); }}
              />
            ) : null}
            {adjustable && entered ? (
              <SeasonRain
                entry={entered}
                run={run}
                busy={career.busy}
                onChange={(rain) => { void career.setRain(id, entered.edition, rain); }}
              />
            ) : null}
            {adjustable && entered ? (
              <SeasonClutch
                entry={entered}
                run={run}
                busy={career.busy}
                onChange={(clutch) => { void career.setClutch(id, entered.edition, clutch); }}
              />
            ) : null}
            {table && mine && results.results ? (
              <SeasonSummary
                season={mine}
                series={results.results.championship}
                counted={table.counted}
                playerName={playerName}
                onFull={() => openTab('standings')}
              />
            ) : null}
          </aside>

          <Tabs value={tab} onValueChange={(value) => openTab(value as DetailTab)} className="min-w-0 gap-4">
            {/* One edition of several, or of a season gone by, says which. */}
            {!manage && closed && named ? (
              <p className="text-sm text-muted-foreground">{t('championships.detail.pastSeason', { edition: named })}</p>
            ) : null}
            {!manage && !own && !closed && editions > 1 && season && career.calendar && edition !== undefined ? (
              <EditionSwitcher
                series={id}
                editions={editions}
                season={season}
                events={career.calendar.events}
                clock={career.calendar.date}
                selected={edition}
                onSelect={openEdition}
              />
            ) : null}
            <TabsList className="h-auto w-full justify-start rounded-none border-b bg-transparent p-0">
              {tabs.map((one) => (
                <TabsTrigger key={one} value={one} className={cn(UNDERLINE_TAB, 'gap-2 px-4 py-2.5')}>
                  {t(`championships.tabs.${one}`)}
                  {one === 'rounds' && table ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      {t('championships.tabs.raced', { count: table.counted, rounds: table.rounds.length })}
                    </span>
                  ) : null}
                  {one === 'standings' && player && table?.counted ? (
                    <ResultCell position={player.position} scored={player.points > 0} prefixed size="sm" />
                  ) : null}
                  {one === 'classes' && listing.series.entries.length > 1 ? (
                    // Neutral on purpose: a count, not one of a closed set.
                    <span className="rounded-full bg-muted px-1.5 text-xs font-normal tabular-nums">
                      {listing.series.entries.length}
                    </span>
                  ) : null}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="rounds" className="flex flex-col gap-3">
              {contract ? (
                <Callout tone="contract" icon={BriefcaseIcon}>
                  {t(CONTRACT_NOTE[contract.pay])}
                </Callout>
              ) : null}
              <RoundTable
                listing={listing}
                entered={entered}
                dates={dates}
                season={table}
                playerName={playerName}
                next={next?.round.id}
                onOpen={openRound}
              />
            </TabsContent>

            {table && results.results ? (
              <TabsContent value="standings">
                <StandingsSection
                  season={table}
                  series={results.results.championship}
                  playerEntry={results.results.playerEntry}
                  playerName={playerName}
                  onOpenRound={openRound}
                />
              </TabsContent>
            ) : null}

            <TabsContent value="classes" className="flex flex-col gap-3">
              {listing.series.entries.length > 1 ? (
                <p className="text-xs text-muted-foreground">{t('championships.detail.classesHint')}</p>
              ) : null}
              {listing.series.entries.map((entry) => (
                <ClassRow
                  key={entry.id}
                  entry={entry}
                  availability={entryAvailability(listing, entry.id)}
                  teams={listing.series.teams ?? []}
                  showDiscipline={mixed}
                  playerSeat={entered?.entry === entry.id ? entered.playerSeat : undefined}
                  playerName={playerName}
                />
              ))}
            </TabsContent>

            <TabsContent value="rules">
              {/* The library's own page shows the purse as written; a
                  career's shows what it would be paid. */}
              <SeasonRules
                series={listing.series}
                speed={manage ? 1 : prizeSpeed(slot)}
                rain={!manage && entered ? rainAllowed(entered.championship, entered) : undefined}
              />
            </TabsContent>
          </Tabs>
        </div>
      ) : null}
      <SkipRoundDialog skip={skip} />
    </ScreenBody>
  );
};
