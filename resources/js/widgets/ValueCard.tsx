import { formatNumber, toast, useTranslation } from '@lathephp/core';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Copy } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { cn } from '../lib/cn';
import { formatMetric } from './number';
import type { ValueResult, WidgetRendererProps } from './types';
import { Button } from '../components/ui/Button';

const WidgetIcon = lazy(() => import('./WidgetIcon'));

/** One number, the number before it and the change between them. */
export function ValueCard({ widget, value }: WidgetRendererProps) {
  const { __ } = useTranslation();
  const result = value as ValueResult | null;
  const number = result?.value ?? null;
  const icon = typeof widget.icon === 'string' ? widget.icon : null;

  if (result === null || (number === 0 && !result.allowZeroResult)) {
    return <p data-slot="empty-description" className="cn-empty-description text-sm font-medium text-muted-foreground">{__('No Data')}</p>;
  }

  // A calculate() that returns a bare number sends no change at all.
  const change = typeof result.change === 'number' && Number.isFinite(result.change) ? result.change : null;
  const direction = change === null ? null : change > 0 ? 'up' : change < 0 ? 'down' : 'flat';
  const Arrow = direction === 'up' ? ArrowUpRight : direction === 'down' ? ArrowDownRight : ArrowRight;

  const full = formatMetric(number, result, true);
  const short = formatMetric(number, result);
  // A rise is good unless the result says lower is better.
  const good = direction === 'flat' ? null : (direction === 'up') !== (result.lowerIsBetter === true);

  return (
    // A container, so the headline's type follows the card's width.
    <div className="@container flex flex-col gap-1 md:gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        {icon !== null && (
          <Suspense fallback={<span className="size-5 shrink-0" />}>
            <WidgetIcon name={icon} />
          </Suspense>
        )}
        {/* The figure's box is its own container, so an icon beside it narrows the type with the room it leaves. */}
        <div className="@container flex min-w-0 flex-1 items-center gap-2">
          {/* From 768 px the type is 11% of its box's width, 15 to 26 px, so 13 characters such as "$1,831,273.43" fit on one line and a row of cards shares one size; a longer number wraps whole. */}
          {/* Below 768 px a figure never splits: the type is 10% of its box's width, 14 to 18 px, so "$12,402,533.31" fits a 153 px box at 15.3 px. */}
          <p className="min-w-0 text-[clamp(0.875rem,10cqi,1.125rem)] leading-6 font-[650] font-stretch-[122%] wrap-anywhere tabular-nums max-md:whitespace-nowrap md:text-[clamp(0.9375rem,11cqi,1.625rem)] md:leading-8 md:tracking-[-0.02em]">
            {/* Every digit on a desktop; a phone shows the short form and reads the full one aloud. */}
            {short === full ? (
              full
            ) : (
              <>
                <span className="max-md:sr-only">{full}</span>
                <span aria-hidden="true" className="md:hidden">
                  {short}
                </span>
              </>
            )}
          </p>
          {result.copyable && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={__('Copy')}
              className="text-muted-foreground"
              onClick={() => {
                void navigator.clipboard.writeText(full).then(() => {
                  toast.success(__('Copied to clipboard'));
                });
              }}
            >
              <Copy aria-hidden="true" className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {change !== null && (
          // A phone shows the change as coloured text alone, without the badge and the previous value.
          <span
            data-change={direction}
            className={cn(
              'inline-flex shrink-0 items-center gap-0.5 font-medium tabular-nums md:h-[22px] md:rounded-(--lathe-badge-radius) md:px-1.5',
              good === true && 'text-success-subtle-foreground md:bg-success-subtle',
              good === false && 'text-destructive-subtle-foreground md:bg-destructive-subtle',
              good === null && 'text-muted-foreground md:bg-muted',
            )}
          >
            <Arrow aria-hidden="true" strokeWidth={2.5} className="size-3" />
            {formatNumber(change / 100, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })}
          </span>
        )}
        {result.previous !== null && change !== null && (
          <span className="text-muted-foreground tabular-nums max-md:hidden">
            {result.previousLabel === null ? __('vs :value', { value: formatMetric(result.previous, result, true) }) : `${result.previousLabel}: ${formatMetric(result.previous, result, true)}`}
          </span>
        )}
        {result.previous === 0 && change === null && <span className="text-muted-foreground">{__('No earlier data to compare with.')}</span>}
      </div>
      {typeof result.description === 'string' && <p className="text-xs text-muted-foreground">{result.description}</p>}
    </div>
  );
}
