import { MoreVerticalIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { FlagButton } from './FlagButton.tsx';
import { MailMenuItems } from './MailMenuItems.tsx';
import type { MailActions } from './types.ts';
import type { Mail } from '../../../../shared/types';
import { Button } from '@/components/ui/button.tsx';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';

interface MailToolsProps {
  /**
   * The mail open.
   */
  mail: Mail;
  /**
   * What its flag and its menu do to it.
   */
  actions: MailActions;
}

// The end of an open mail's top line: the flag that marks it important, and
// its menu.
export const MailTools = ({ mail, actions }: MailToolsProps) => {
  const { t } = useTranslation();

  return (
    <span className="flex items-center">
      <FlagButton important={mail.important === true} onImportant={actions.onImportant} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="size-8" aria-label={t('inbox.menu.label')}>
            <MoreVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <MailMenuItems mail={mail} actions={actions} as={DropdownMenuItem} />
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
};
