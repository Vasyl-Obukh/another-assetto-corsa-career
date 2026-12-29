import { FlagIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';

interface FlagButtonProps {
  /**
   * Whether the mail is marked important.
   */
  important: boolean;
  /**
   * Called to mark it important, or no longer so.
   * @param important Whether it is important
   */
  onImportant: (important: boolean) => void;
  /**
   * Its size and place.
   */
  className?: string;
}

// The flag that marks a mail important: an outline until it is, filled red
// once it is.
export const FlagButton = ({ important, onImportant, className }: FlagButtonProps) => {
  const { t } = useTranslation();
  const label = t(important ? 'inbox.menu.unimportant' : 'inbox.menu.important');

  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn('size-8', className)}
      aria-label={label}
      title={label}
      onClick={() => onImportant(!important)}
    >
      <FlagIcon className={cn(important ? 'fill-mail-important text-mail-important' : 'text-muted-foreground')} />
    </Button>
  );
};
