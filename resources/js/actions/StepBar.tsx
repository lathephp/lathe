import { useTranslation } from '@lathephp/core';
import { Check } from 'lucide-react';
import { cn } from '../lib/cn';

/** The numbered steps of a dialog, the current one marked aria-current="step" and the done ones ticked. */
export function StepBar({ steps, current }: { steps: string[]; current: number }) {
  const { __ } = useTranslation();

  return (
    // The number in each dot is CSS content, so a step reads as its name alone.
    <ol aria-label={__('Steps')} className="flex items-center gap-3 max-md:flex-wrap max-md:gap-x-4 max-md:gap-y-2">
      {steps.map((label, index) => (
        <li
          key={label}
          aria-current={index === current ? 'step' : undefined}
          className={cn(
            "flex flex-1 items-center gap-2 text-[13px] font-medium whitespace-nowrap after:ms-1 after:h-px after:flex-1 after:bg-border after:content-[''] last:flex-none last:after:hidden max-md:flex-none max-md:after:hidden",
            index <= current ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          <span
            data-step={index + 1}
            className={cn(
              'inline-flex size-[22px] shrink-0 items-center justify-center rounded-full text-xs font-semibold',
              index < current && 'bg-success-subtle text-success-subtle-foreground',
              index === current && 'bg-primary text-primary-foreground before:content-[attr(data-step)]',
              index > current && 'border border-border before:content-[attr(data-step)]',
            )}
          >
            {index < current && <Check aria-hidden="true" className="size-3" strokeWidth={3} />}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
