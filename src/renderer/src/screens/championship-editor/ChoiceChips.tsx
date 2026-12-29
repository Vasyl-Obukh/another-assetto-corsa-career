import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils.ts';

interface ChoiceChipsProps<T extends string | number> {
  /**
   * What the group is announced as, already translated.
   */
  label: string;
  /**
   * Every choice, in the order offered.
   */
  options: readonly T[];
  /**
   * The choice made.
   */
  value: T;
  /**
   * Names one choice.
   * @param option The choice
   * @returns Its label, already translated
   */
  labelOf: (option: T) => string;
  /**
   * The colour a chosen option wears, for a closed set with a colour family of
   * its own. Left out, the chosen option is lifted rather than tinted.
   * @param option The choice
   * @returns Its accent classes
   */
  accentOf?: (option: T) => string | undefined;
  /**
   * The picture before one choice's name.
   * @param option The choice
   * @returns Its icon, or null for none
   */
  iconOf?: (option: T) => LucideIcon | null;
  /**
   * Whether the choices share the whole width evenly.
   */
  wide?: boolean;
  /**
   * Whether it cannot be changed just now.
   */
  disabled?: boolean;
  /**
   * Whether one choice cannot be made just now, while the rest can.
   * @param option The choice
   * @returns True to hold it out of reach
   */
  unavailable?: (option: T) => boolean;
  /**
   * Called with the choice made.
   * @param next The choice
   */
  onChange: (next: T) => void;
}

/**
 * A handful of choices shown all at once, for a set short enough that a select
 * would hide what the options are.
 */
export const ChoiceChips = <T extends string | number>({
  label, options, value, labelOf, accentOf, iconOf, wide, disabled, unavailable, onChange,
}: ChoiceChipsProps<T>) => (
  <div
    role="radiogroup"
    aria-label={label}
    className={cn(
      'gap-0.5 rounded-lg border p-0.5',
      wide ? 'grid w-full auto-cols-fr grid-flow-col' : 'inline-flex w-fit flex-wrap',
    )}
  >
    {options.map((option) => {
      const chosen = option === value;
      const Icon = iconOf?.(option) ?? null;

      return (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={chosen}
          disabled={disabled || unavailable?.(option)}
          className={cn(
            'rounded-md px-2.5 py-1 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
            iconOf && 'inline-flex items-center justify-center gap-1.5',
            !chosen && 'text-muted-foreground hover:bg-accent hover:text-foreground',
            chosen && (accentOf?.(option) ?? 'bg-card text-foreground shadow-sm ring-1 ring-border'),
          )}
          onClick={() => onChange(option)}
        >
          {Icon ? <Icon className="size-4 shrink-0" /> : null}
          {labelOf(option)}
        </button>
      );
    })}
  </div>
);
