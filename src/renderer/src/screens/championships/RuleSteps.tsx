import { cn } from '@/lib/utils.ts';

interface RuleStepsProps<T extends string | number> {
  /**
   * Every choice the editor offers.
   */
  options: readonly T[];
  /**
   * The one the rules state, or the one an unset rule races at.
   */
  value: T;
  /**
   * Whether the rules leave it to Assetto Corsa, which lights the choice muted.
   */
  unset: boolean;
  /**
   * What a choice is called.
   * @param option The choice
   * @returns Its label
   */
  labelOf: (option: T) => string;
}

// The editor's choices for a rule, read-only, with the one in force lit - so a
// rule reads the same where it is set and where it is looked up. Neutral on
// purpose: a rule's options are not a set any screen colours.
export const RuleSteps = <T extends string | number>({
  options, value, unset, labelOf,
}: RuleStepsProps<T>) => (
  <span className="inline-flex w-fit flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
    {(options.includes(value) ? options : [...options, value].sort((a, b) => (a < b ? -1 : 1))).map((option) => (
      <span
        key={option}
        className={cn(
          'rounded-md px-2.5 py-0.5 text-xs text-muted-foreground tabular-nums',
          option === value && !unset && 'bg-card font-semibold text-foreground shadow-xs',
          option === value && unset && 'ring-1 ring-border ring-inset',
        )}
      >
        {labelOf(option)}
      </span>
    ))}
  </span>
);
