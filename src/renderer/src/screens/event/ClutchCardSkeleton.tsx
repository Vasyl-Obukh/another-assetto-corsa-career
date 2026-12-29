import { useTranslation } from 'react-i18next';

import { clutchReady } from '../../../../shared/utils/clutch';
import { useSettings } from '@/app';
import { Shimmer } from '@/components';
import {
  Card, CardContent, CardHeader, CardTitle,
} from '@/components/ui/card.tsx';

interface ClutchCardSkeletonProps {
  /**
   * Whether the loaded card carries what it follows and a note under that.
   */
  note?: boolean;
}

/**
 * A Clutch card while its page is read - and as absent as the card is until
 * the player has bound both.
 */
export const ClutchCardSkeleton = ({ note = false }: ClutchCardSkeletonProps) => {
  const { t } = useTranslation();
  const { settings } = useSettings();

  if (!clutchReady(settings.clutch)) return null;

  return (
    <Card className="gap-3 py-3">
      <CardHeader className="px-3">
        <CardTitle className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('clutch.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 px-3">
        <Shimmer className="h-8.25 w-full rounded-lg" />
        <div className="flex h-5.5 items-center justify-between gap-2">
          <Shimmer className="h-3.5 w-32" />
          <Shimmer className="h-5.5 w-16" />
        </div>
        {note ? (
          <>
            <Shimmer className="h-3 w-36" />
            <Shimmer className="h-8 w-full rounded-md" />
          </>
        ) : null}
      </CardContent>
    </Card>
  );
};
