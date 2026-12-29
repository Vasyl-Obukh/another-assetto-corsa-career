import { RoundTableHead } from './RoundTableHead.tsx';
import { RoundTableRow } from './RoundTableRow.tsx';
import type { SeasonEntry, SeriesListing } from '../../../../shared/types';
import type { SeasonResults } from '@/lib/season-results';

interface RoundTableProps {
  /**
   * The championship and its availability.
   */
  listing: SeriesListing;
  /**
   * The career's season in it, when it has entered the championship.
   */
  entered: SeasonEntry | null;
  /**
   * Each round's day in the edition shown, as an ISO date by the round's id, or
   * null on a page that dates nothing.
   */
  dates: ReadonlyMap<string, string> | null;
  /**
   * The season so far, whose raced rounds name their winners - simulated ones
   * included, for a championship the career is not in.
   */
  season: SeasonResults | null;
  /**
   * What the player is called.
   */
  playerName: string;
  /**
   * The round the page points at next, by its id.
   */
  next?: string;
  /**
   * Called to open a round's own page. Left out on a page that races nothing.
   * @param round The round's id
   */
  onOpen?: (round: string) => void;
}

// The season as a results sheet: one row per round, its event and how long
// its races run, in a career its date, and where the player finished once they
// are in it.
export const RoundTable = ({
  listing, entered, dates, season, playerName, next, onOpen,
}: RoundTableProps) => {
  const career = entered !== null;

  return (
    <div className="overflow-x-auto rounded-xl border bg-card shadow-sm">
      <table className="w-full border-collapse text-sm">
        <RoundTableHead dated={dates !== null} career={career} />
        <tbody>
          {listing.series.rounds.map((round, index) => (
            <RoundTableRow
              key={round.id}
              listing={listing}
              round={round}
              number={index + 1}
              dated={dates !== null}
              date={dates?.get(round.id)}
              career={career}
              event={entered?.events.find((one) => one.round === round.id)}
              column={season?.rounds.find((one) => one.round.id === round.id)}
              entry={entered?.entry ?? listing.series.entries[0]?.id ?? ''}
              playerSeat={entered?.playerSeat}
              car={entered?.car.model}
              playerName={playerName}
              next={round.id === next}
              onOpen={onOpen ? () => onOpen(round.id) : undefined}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};
