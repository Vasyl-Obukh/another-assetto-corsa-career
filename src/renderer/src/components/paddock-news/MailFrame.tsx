import type { ReactNode } from 'react';

import { useFormat } from '@/i18n';

interface MailFrameProps {
  /**
   * The chips heading it: what kind of mail it is, and anything it stands on.
   */
  chips: ReactNode;
  /**
   * The day it arrived, as an ISO date.
   */
  arrived: string;
  /**
   * Its subject.
   */
  title: string;
  /**
   * Its flag and its menu.
   */
  tools: ReactNode;
  /**
   * The mail itself.
   */
  children: ReactNode;
}

// A mail that wants no answer, opened beside the list: its chips, the day it
// came, its flag and its menu, its subject, then whatever it says. With no answer there
// is no reply bar - the one action is the menu's.
export const MailFrame = ({
  chips, arrived, title, tools, children,
}: MailFrameProps) => {
  const { formatDay } = useFormat();

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-5 p-6">
          <div className="flex flex-wrap items-center gap-2">
            {chips}
            <span className="ml-auto text-xs text-muted-foreground">{formatDay(arrived)}</span>
            {tools}
          </div>

          <div className="flex w-full max-w-3xl flex-col gap-5">
            <h2 className="text-xl font-semibold" data-selectable>{title}</h2>

            {children}
          </div>
        </div>
      </div>
    </section>
  );
};
