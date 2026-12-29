import { ChevronRightIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import { ClutchCard } from './ClutchCard.tsx';
import { StrengthNote } from './StrengthNote.tsx';
import type { ClutchChoice, EventClutch } from '../../../../shared/types';

interface RoundClutchProps {
  /**
   * What the round asks for, and what it follows.
   */
  clutch: EventClutch;
  /**
   * The car it is raced in, by its folder name.
   */
  car: string;
  /**
   * Where the championship's page is, for the season's own say - or null for a
   * historic event, which is one event and has no season.
   */
  championship: string | null;
  /**
   * Whether a command is under way.
   */
  busy: boolean;
  /**
   * Called with the round's new say.
   * @param clutch The choice, or null to follow the season
   */
  onChange: (clutch: ClutchChoice | null) => void;
}

/**
 * Which clutch one of the career's rounds is driven with. Open until the round
 * is over, since it reaches only the next session launched.
 */
export const RoundClutch = ({
  clutch, car, championship, busy, onChange,
}: RoundClutchProps) => {
  const { t } = useTranslation();
  const { own, season } = clutch;

  return (
    <ClutchCard
      value={own ?? season}
      car={car}
      busy={busy}
      onReset={own === null ? undefined : () => onChange(null)}
      onChange={onChange}
    >
      {championship === null ? null : (
        <>
          {own === null ? <span className="text-xs text-muted-foreground">{t('clutch.followsSeason')}</span> : null}
          <StrengthNote>
            {t(`clutch.season.${season}`)}
            {' '}
            <Link to={championship} className="inline-flex items-center font-medium text-primary hover:underline">
              {t('clutch.change')}
              <ChevronRightIcon className="size-3.5" />
            </Link>
          </StrengthNote>
        </>
      )}
    </ClutchCard>
  );
};
