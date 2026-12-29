import {
  ExternalLinkIcon, FlagIcon, FlagOffIcon, MailIcon, MailOpenIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';

import type { MailActions } from './types.ts';
import type { Mail } from '../../../../shared/types';
import type { ContextMenuItem } from '@/components/ui/context-menu.tsx';
import type { DropdownMenuItem } from '@/components/ui/dropdown-menu.tsx';

interface MailMenuItemsProps {
  /**
   * The mail.
   */
  mail: Mail;
  /**
   * What the menu does to it.
   */
  actions: MailActions;
  /**
   * The line item of the menu it is drawn in: a button's, or a right-click's.
   */
  as: typeof DropdownMenuItem | typeof ContextMenuItem;
}

// What can be done with a mail, the same in the open mail's menu and in the
// one a right-click opens on the list.
export const MailMenuItems = ({ mail, actions, as: Item }: MailMenuItemsProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { link, onOpened, onImportant } = actions;

  return (
    <>
      <Item onSelect={() => onOpened(!mail.opened)}>
        {mail.opened ? <MailIcon /> : <MailOpenIcon />}
        {t(mail.opened ? 'inbox.menu.unread' : 'inbox.menu.read')}
      </Item>
      <Item onSelect={() => onImportant(!mail.important)}>
        {mail.important ? <FlagOffIcon /> : <FlagIcon />}
        {t(mail.important ? 'inbox.menu.unimportant' : 'inbox.menu.important')}
      </Item>
      {link ? (
        <Item onSelect={() => { void navigate(link.to); }}>
          <ExternalLinkIcon />
          {link.label}
        </Item>
      ) : null}
    </>
  );
};
