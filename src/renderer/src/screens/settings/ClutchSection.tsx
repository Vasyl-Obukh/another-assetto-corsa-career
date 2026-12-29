import { InfoIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ClutchTile } from './ClutchTile.tsx';
import { CLUTCH_INPUTS } from '../../../../shared/constants';
import { clutchReady } from '../../../../shared/utils/clutch';
import { useSettings } from '@/app';
import { ErrorCard, PedalsIcon, SettingsSection } from '@/components';
import { useClutchInputs } from '@/hooks';

export const ClutchSection = () => {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const inputs = useClutchInputs();

  return (
    <SettingsSection
      id="clutch"
      icon={PedalsIcon}
      tone="you"
      title={t('clutch.title')}
      hint={t('settings.clutch.hint')}
      footer={clutchReady(settings.clutch) ? undefined : (
        <>
          <InfoIcon className="size-3.5 shrink-0" />
          {t('settings.clutch.both')}
        </>
      )}
    >
      <div className="flex flex-col gap-3">
        {inputs.error ? <ErrorCard error={inputs.error} onDismiss={inputs.dismissError} /> : null}
        <div className="grid gap-2.5 md:grid-cols-2">
          {CLUTCH_INPUTS.map((input) => (
            <ClutchTile key={input} input={input} binding={settings.clutch[input]} inputs={inputs} />
          ))}
        </div>
      </div>
    </SettingsSection>
  );
};
