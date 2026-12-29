/**
 * The page a mail is about, as its menu offers it.
 */
export interface MailLink {
  /**
   * The URL.
   */
  to: string;
  /**
   * What opening it is called.
   */
  label: string;
}

/**
 * What a mail's flag and menu do to it, the same from the list and from the
 * mail open.
 */
export interface MailActions {
  /**
   * The page it is about, or null when there is none to open.
   */
  link: MailLink | null;
  /**
   * Called to mark it read, or unread again.
   * @param opened Whether it is read
   */
  onOpened: (opened: boolean) => void;
  /**
   * Called to mark it important, or no longer so.
   * @param important Whether it is important
   */
  onImportant: (important: boolean) => void;
}
