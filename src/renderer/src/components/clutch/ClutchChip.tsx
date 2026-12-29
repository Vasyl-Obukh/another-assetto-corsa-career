import { useTranslation } from 'react-i18next';

import { CLUTCH_ICON } from './constants.ts';
import type { ClutchInput } from '../../../../shared/types';
import { Badge } from '@/components/ui/badge.tsx';
import { CLUTCH_ACCENT } from '@/lib/accents';

interface ClutchChipProps {
  /**
   * Which clutch.
   */
  input: ClutchInput;
}

// Says which clutch a race is driven with.
export const ClutchChip = ({ input }: ClutchChipProps) => {
  const { t } = useTranslation();
  const Icon = CLUTCH_ICON[input];

  return (
    <Badge className={CLUTCH_ACCENT[input]}>
      <Icon />
      {t(`clutch.choice.${input}`)}
    </Badge>
  );
};
