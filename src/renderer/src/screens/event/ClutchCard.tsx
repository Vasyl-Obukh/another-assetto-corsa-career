import { RotateCcwIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { CLUTCH_CHOICES } from '../../../../shared/constants';
import type { ClutchChoice } from '../../../../shared/types';
import { clutchReady } from '../../../../shared/utils/clutch';
import { useSettings } from '@/app';
import { CLUTCH_ICON, ClutchChip, Shimmer } from '@/components';
import { Button } from '@/components/ui/button.tsx';
import {
  Card, CardContent, CardHeader, CardTitle,
} from '@/components/ui/card.tsx';
import { useCarNames, useClutchForCar } from '@/hooks';
import { CLUTCH_ACCENT } from '@/lib/accents';
import { ChoiceChips } from '@/screens/championship-editor';

interface ClutchCardProps {
  /**
   * What is asked for.
   */
  value: ClutchChoice;
  /**
   * The car driven, by its folder name, or null until there is one.
   */
  car: string | null;
  /**
   * Whether it cannot be changed just now.
   */
  busy?: boolean;
  /**
   * Goes back to following what is above it, where it says something else.
   */
  onReset?: () => void;
  /**
   * Called with the choice made.
   * @param next The choice
   */
  onChange: (next: ClutchChoice) => void;
  /**
   * What the page says under the choice.
   */
  children?: ReactNode;
}

/**
 * Which clutch something is driven with, and what Auto comes to for its car.
 * Nothing at all until the player has bound both.
 */
export const ClutchCard = ({
  value, car, busy, onReset, onChange, children,
}: ClutchCardProps) => {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const ready = clutchReady(settings.clutch);
  const asked = ready && value === 'auto' ? car : null;
  const input = useClutchForCar(asked);
  const nameOf = useCarNames(asked === null ? [] : [asked]);

  if (!ready) return null;

  return (
    <Card className="gap-3 py-3">
      <CardHeader className="flex items-center justify-between gap-2 px-3">
        <CardTitle className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('clutch.title')}
        </CardTitle>
        {onReset ? (
          <Button type="button" variant="ghost" size="sm" className="-my-1 h-7" disabled={busy} onClick={onReset}>
            <RotateCcwIcon />
            {t('clutch.reset')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-3">
        <ChoiceChips<ClutchChoice>
          label={t('clutch.title')}
          options={CLUTCH_CHOICES}
          value={value}
          labelOf={(one) => t(`clutch.choice.${one}`)}
          iconOf={(one) => (one === 'auto' ? null : CLUTCH_ICON[one])}
          // Auto stays neutral, being whichever of the two the car needs.
          accentOf={(one) => (one === 'auto' ? undefined : CLUTCH_ACCENT[one])}
          disabled={busy}
          wide
          onChange={onChange}
        />
        {asked === null ? null : (
          <div className="flex min-h-5.5 items-center justify-between gap-2 text-sm">
            <span className="truncate">{nameOf(asked)}</span>
            {input === undefined ? <Shimmer className="h-5.5 w-16" /> : null}
            {input === null ? (
              <span className="shrink-0 text-xs text-muted-foreground">{t('clutch.asContentManager')}</span>
            ) : null}
            {input ? <ClutchChip input={input} /> : null}
          </div>
        )}
        {children}
      </CardContent>
    </Card>
  );
};
