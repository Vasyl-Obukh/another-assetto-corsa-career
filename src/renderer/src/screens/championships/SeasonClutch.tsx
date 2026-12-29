import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { ChampionshipRun, ClutchChoice, SeasonEntry } from '../../../../shared/types';
import { clutchChoice } from '../../../../shared/utils/clutch';
import { ClutchChip } from '@/components';
import { Badge } from '@/components/ui/badge.tsx';
import { path } from '@/lib/routes';
import { ClutchCard } from '@/screens/event';

interface SeasonClutchProps {
  /**
   * The edition the career is in.
   */
  entry: SeasonEntry;
  /**
   * The run a round's link names.
   */
  run: Partial<ChampionshipRun>;
  /**
   * Whether a command is under way.
   */
  busy: boolean;
  /**
   * Called with the season's new say.
   * @param clutch The choice, or null for Auto
   */
  onChange: (clutch: ClutchChoice | null) => void;
}

/**
 * Which clutch every round of an edition the career is in is driven with, and
 * the rounds still to come that say otherwise - each set on its round's page.
 */
export const SeasonClutch = ({
  entry, run, busy, onChange,
}: SeasonClutchProps) => {
  const { t } = useTranslation();
  const season = clutchChoice(entry);
  const own = entry.events.flatMap(({ round, status, clutch }) => (
    status === 'scheduled' && clutch !== undefined && clutch !== season ? [{ round, clutch }] : []
  ));

  return (
    <ClutchCard
      value={season}
      car={entry.car.model}
      busy={busy}
      onReset={season === 'auto' ? undefined : () => onChange(null)}
      onChange={(next) => onChange(next === 'auto' ? null : next)}
    >
      {own.length > 0 ? (
        <div className="flex flex-col gap-0.5 border-t pt-2.5">
          <span className="text-[0.65rem] font-semibold tracking-wide text-muted-foreground uppercase">
            {t('clutch.ownRounds')}
          </span>
          {own.map(({ round, clutch }) => (
            <Link
              key={round}
              to={path.event({ series: entry.series, round }, run)}
              className="-mx-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-md px-1.5 py-1 text-sm hover:bg-accent"
            >
              <span className="truncate">
                {entry.championship.rounds.find((one) => one.id === round)?.name ?? round}
              </span>
              {/* Auto is neutral, being whichever of the two the car needs. */}
              {clutch === 'auto'
                ? <Badge variant="outline">{t('clutch.choice.auto')}</Badge>
                : <ClutchChip input={clutch} />}
            </Link>
          ))}
        </div>
      ) : null}
    </ClutchCard>
  );
};
