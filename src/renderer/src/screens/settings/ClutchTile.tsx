import { XIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { ClutchBinding, ClutchInput } from '../../../../shared/types';
import { CLUTCH_ICON } from '@/components';
import { Button } from '@/components/ui/button.tsx';
import type { ClutchInputsState } from '@/hooks';
import { CLUTCH_ACCENT } from '@/lib/accents';
import { pressedBy } from '@/lib/clutch';
import { cn } from '@/lib/utils.ts';

interface ClutchTileProps {
  /**
   * Which clutch it binds.
   */
  input: ClutchInput;
  /**
   * What it is bound to, or null while it is not.
   */
  binding: ClutchBinding | null;
  /**
   * The devices, and the commands that bind.
   */
  inputs: ClutchInputsState;
}

/**
 * One of the player's clutches: what it is bound to, how far it is pressed now,
 * and the ways to bind it.
 */
export const ClutchTile = ({ input, binding, inputs }: ClutchTileProps) => {
  const { t } = useTranslation();
  const Icon = CLUTCH_ICON[input];
  const listening = inputs.listening === input;
  const idle = binding ? pressedBy(binding, inputs.devices) : 0;
  const pressed = listening ? inputs.travel : idle;

  let says = t('settings.clutch.notSet');
  if (binding) says = t('settings.clutch.axis', { number: binding.axle + 1 });
  if (listening) says = t(inputs.ready ? 'settings.clutch.press' : 'settings.clutch.reading');

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg border p-3',
        !binding && !listening && 'border-dashed',
        listening && 'border-primary ring-1 ring-primary',
      )}
    >
      <div className="flex h-8 items-center gap-2">
        <span className={cn('grid size-7 place-items-center rounded-md', CLUTCH_ACCENT[input])}>
          <Icon className="size-4" />
        </span>
        <span className="flex-1 text-sm font-semibold">{t(`clutch.choice.${input}`)}</span>
        {binding && !listening ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground"
            aria-label={t('settings.clutch.clear')}
            title={t('settings.clutch.clear')}
            onClick={() => inputs.clear(input)}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>

      <span className={cn('truncate text-sm font-medium', !binding && !listening && 'text-muted-foreground')}>{says}</span>
      <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-muted">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${pressed * 100}%` }} />
      </span>

      <div className="mt-1 flex flex-wrap gap-1.5">
        {listening ? (
          <Button type="button" variant="outline" size="sm" onClick={inputs.cancel}>{t('settings.clutch.cancel')}</Button>
        ) : (
          <>
            <Button type="button" variant={binding ? 'outline' : 'default'} size="sm" onClick={() => inputs.bind(input)}>
              {t(binding ? 'settings.clutch.rebind' : 'settings.clutch.bind')}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => inputs.copy(input)}>
              {t('settings.clutch.copy')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
};
