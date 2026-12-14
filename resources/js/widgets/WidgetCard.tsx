import { on, request, useTranslation } from '@lathephp/core';
import { lazy, type ReactNode, Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Select } from '../components/ui/Select';
import { cn } from '../lib/cn';
import { HelpTooltip } from './HelpTooltip';
import { filterParams } from './filterParams';
import { cellClass } from './layout';
import { WidgetMeta } from './meta';
import { widgetRenderers } from './registry';
import type { DashboardFilterValues, TableSort, WidgetDescriptor } from './types';
import { dashboardPairs, useWidgetValue } from './useWidgetValue';
import { WidgetChoice } from './WidgetChoice';
import { WidgetMenu } from './WidgetMenu';

const WidgetIcon = lazy(() => import('./WidgetIcon'));

/** The skeleton stays this long at least, so a fast answer does not flash. */
const skeletonFloor = 300;

export interface WidgetCardProps {
  widget: WidgetDescriptor;
  /** The card's value endpoint. */
  url: string;
  /** Sent with every value request, such as resourceId on a detail page. */
  params?: Record<string, string>;
  /** Hands the grid a function that refetches the card, for the Refresh button. */
  register?: (reload: () => void) => () => void;
  /** The range the host picked for every card, as a dashboard's header does; the card then has no picker of its own. */
  range?: string;
  /** On a dashboard with filters: their values. The card sends those it reads (the descriptor's dashboardFilters) and refetches when one changes. */
  dashboardFilters?: DashboardFilterValues;
  /** Gives the card its ⋯ menu, as a dashboard does. */
  menu?: boolean;
  /** Customize mode's header for the card. The card then keeps its last value, dimmed, and does not refetch. */
  edit?: ReactNode;
}

export function WidgetCard({ widget, url, params, register, range: hostRange, dashboardFilters, menu = false, edit }: WidgetCardProps) {
  const { __ } = useTranslation();
  const Renderer = widgetRenderers[widget.component];
  const fetches = widget.requestsValue && Renderer !== undefined;
  const first = widget.ranges.find((option) => option.value === widget.defaultRange) ?? widget.ranges[0];
  const [ownRange, setRange] = useState(first === undefined ? null : String(first.value));
  const range = hostRange ?? ownRange;
  // The filters of the last filters:changed, sent with every later request and part of the cache key.
  const [filters, setFilters] = useState<[string, string][]>([]);
  // The dashboard's values this card reads; a card that reads none sends none, so its query key never moves.
  const pairs = dashboardPairs(dashboardFilters, widget.dashboardFilters ?? []);
  // The card's own pick, from the page's saved one; a card with no choices sends none.
  const [choice, setChoice] = useState(widget.choice ?? null);
  // A table's sort, sent as sort and direction once a header is clicked.
  const [sort, setSort] = useState<TableSort | null>(null);
  const sent = (own = filters, pick = choice, order = sort): [string, string][] => [
    ...pairs,
    ...(pick === null ? [] : [['choice', pick] as [string, string]]),
    ...(order === null ? [] : [['sort', order.key] as [string, string], ['direction', order.direction] as [string, string]]),
    ...own,
  ];
  const editing = edit !== undefined;
  const { value, failed, fetchNow } = useWidgetValue(url, range, sent(), params, { enabled: fetches, poll: editing ? 0 : widget.refreshEvery });
  // True while a load the user asked for is out: a range change, Try again or Refresh.
  const [pending, setPending] = useState(false);
  // True while a sort loads: the card dims its rows rather than holding the skeleton, so the clicked header stays.
  const [dim, setDim] = useState(false);
  // A value the cache already holds shows at once; only a card with nothing to show holds the skeleton.
  const [held, setHeld] = useState(fetches && value === undefined);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef(0);
  // The header's right-hand slot, where a renderer puts a line such as a trend's latest value.
  const [meta, setMeta] = useState<HTMLSpanElement | null>(null);
  // A value or progress card is one number under a muted title; any other card has a heading.
  const compact = widget.component === 'value-widget' || widget.component === 'progress-widget';
  // A table runs to the card's edges, so the card pads only its header.
  const flush = widget.component === 'table-widget';
  const picker = hostRange === undefined && widget.ranges.length > 0;

  // Puts up the skeleton for at least the floor, then asks past the cache: a range change, Try again or Refresh.
  // Under a host range, or for a sort, the card dims its last value instead, so it holds no skeleton.
  const load = (nextRange = range, nextChoice = choice, nextSort = sort, dimmed = false) => {
    const id = ++latest.current;
    setPending(true);
    setDim(dimmed);

    if (hostRange === undefined && !dimmed) {
      setHeld(true);
      clearTimeout(holdTimer.current);
      holdTimer.current = setTimeout(() => {
        setHeld(false);
      }, skeletonFloor);
    }

    void fetchNow(nextRange, sent(filters, nextChoice, nextSort)).then(() => {
      if (id === latest.current) {
        setPending(false);
      }
    });
  };
  // Asks past the cache and keeps the number on screen until the answer: an event.
  const quietly = useEffectEvent((nextFilters: [string, string][] = filters) => {
    void fetchNow(range, sent(nextFilters));
  });
  const visibly = useEffectEvent(() => {
    load();
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      setHeld(false);
    }, skeletonFloor);

    return () => {
      clearTimeout(timer);
      clearTimeout(holdTimer.current);
    };
  }, []);

  useEffect(() => {
    const refetch = () => {
      quietly();
    };
    const refilter = (payload: unknown) => {
      const next = filterParams(payload);
      quietly(next);
      setFilters(next);
    };
    const offs = editing
      ? []
      : [
          fetches && widget.refreshWhenActionsRun ? on('actions:ran', refetch) : null,
          fetches && widget.refreshWhenFiltersChange ? on('filters:changed', refilter) : null,
        ];

    return () => {
      offs.forEach((off) => off?.());
    };
  }, [fetches, editing, widget.refreshWhenActionsRun, widget.refreshWhenFiltersChange]);

  // The host's range or the dashboard values this card reads changed: the mount read the first ones through the cache, so only later changes refetch.
  const pairsKey = JSON.stringify(pairs);
  const shown = useRef({ range: hostRange, pairs: pairsKey });
  const repick = useEffectEvent(() => {
    if (fetches && (shown.current.range !== hostRange || shown.current.pairs !== pairsKey)) {
      shown.current = { range: hostRange, pairs: pairsKey };
      load();
    }
  });

  useEffect(() => {
    repick();
  }, [hostRange, pairsKey]);

  useEffect(
    () =>
      fetches
        ? register?.(() => {
            visibly();
          })
        : undefined,
    [fetches, register],
  );

  const csvQuery = new URLSearchParams([...(range === null ? [] : [['range', range]]), ...sent([])]).toString();
  const csvUrl = `${url}/csv${csvQuery === '' ? '' : `?${csvQuery}`}`;
  const error = Renderer === undefined || (!pending && failed);
  const refreshing = !error && (hostRange !== undefined || dim) && pending && value !== undefined;
  const loading = !error && !refreshing && (held || pending || (fetches && value === undefined));
  const skeleton = (
    <div role="status" aria-label={__('Loading')} className="flex flex-col gap-2.5">
      <div data-slot="skeleton" className="cn-skeleton h-[26px] w-[70%]" />
      <div data-slot="skeleton" className="cn-skeleton h-3.5 w-1/2" />
      <div data-slot="skeleton" className="cn-skeleton h-6 w-full" />
    </div>
  );

  return (
    // The card does not clip, so its menu can open past its edge; its body clips instead.
    <Card
      data-lathe-widget={widget.uriKey}
      aria-busy={refreshing || undefined}
      className={cn(
        'relative flex flex-col overflow-visible text-base',
        editing ? 'gap-2 border border-dashed border-ring px-3 pt-2.5 pb-3 ring-0' : flush ? 'gap-2 pt-3 pb-0 md:gap-3 md:pt-[18px]' : 'p-3 md:px-5 md:py-[18px]',
        !editing && !flush && (compact ? 'gap-1 md:gap-1.5' : 'gap-2 md:gap-3'),
        cellClass(widget),
      )}
    >
      {refreshing && <span aria-hidden="true" className="absolute start-0 top-0 h-0.5 w-[55%] rounded-ss-[inherit] bg-brand" />}
      {edit ?? (
        // The row wraps, so a range select drops below a title too wide to share its row, rather than cutting a word.
        // Two across on a phone, a value card's select always sits under its title, so cards side by side match;
        // a card with the ⋯ menu keeps one row, so the menu stays beside the title.
        <div
          className={cn(
            'flex min-h-[18px] flex-wrap items-center justify-between gap-2',
            flush && 'px-3 md:px-5',
            compact && widget.columns <= 4 && picker && !menu &&'max-md:flex-col max-md:items-start',
          )}
        >
          <div className="flex min-w-0 items-center gap-1">
            {/* Before the title, so the figure's line holds the figure alone and keeps its row's size. */}
            {typeof widget.icon === 'string' && (
              <Suspense fallback={<span className="size-4 shrink-0" />}>
                <WidgetIcon name={widget.icon} />
              </Suspense>
            )}
            {/* A title too long for its row wraps whole, as a legend label does. */}
            <h2 className={cn('wrap-break-word', compact ? 'text-xs font-medium text-muted-foreground md:text-[13px]' : 'text-sm font-semibold')}>{widget.name}</h2>
            {/* What the card follows on a narrowed list, such as a tab; it truncates so the row keeps one line. */}
            {value?.scope !== undefined && <span className="min-w-0 truncate text-xs text-muted-foreground">{value.scope}</span>}
            {widget.help !== null && <HelpTooltip text={widget.help} width={widget.helpWidth} />}
          </div>
          {refreshing ? (
            <span className="text-xs text-muted-foreground">{__('Updating…')}</span>
          ) : (
            value?.fallbackRange !== undefined && <span className="shrink-0 text-xs text-muted-foreground">{value.fallbackRange.label}</span>
          )}
          {/* Always mounted, so a renderer's portal never loses its node; hidden while the header says something else. */}
          <span
            ref={setMeta}
            className={cn(
              'ms-auto min-w-0 text-end text-xs wrap-break-word text-muted-foreground tabular-nums empty:hidden',
              (refreshing || value?.fallbackRange !== undefined) && 'hidden',
            )}
          />
          {picker && (
            <Select
              aria-label={__('Range')}
              size="sm"
              value={range ?? ''}
              options={widget.ranges.map((option) => ({ value: String(option.value), label: option.label }))}
              onChange={(next) => {
                setRange(next);
                load(next);
              }}
            />
          )}
          {widget.choices !== undefined && choice !== null && (
            <WidgetChoice
              name={widget.name}
              choices={widget.choices}
              value={choice}
              onChange={(next) => {
                setChoice(next);
                load(range, next);

                // Only a dashboard saves a pick, per user per card; a failed save leaves the pick on screen.
                if (menu) {
                  void request(`${url}/choice`, { method: 'PUT', body: { choice: next }, toastOnError: false }).catch(() => undefined);
                }
              }}
            />
          )}
          {menu && fetches && (
            <WidgetMenu
              name={widget.name}
              link={value?.link ?? null}
              csv={widget.csv === true ? csvUrl : null}
              onRefresh={() => {
                load();
              }}
            />
          )}
        </div>
      )}
      <div
        inert={editing}
        className={cn('min-h-0 flex-1 overflow-hidden', flush && !editing && (error || loading) && 'px-3 pb-3 md:px-5 md:pb-[18px]', refreshing && 'opacity-60', editing && 'pointer-events-none opacity-55')}>
        {error ? (
          <div className="flex flex-col items-start gap-1.5 text-[13px]">
            <p className="flex items-center gap-1.5 font-medium text-destructive-subtle-foreground">
              {/* Drawn here: lucide's CircleAlert would split into a chunk the index's first load then fetches. */}
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5 shrink-0 fill-none stroke-current stroke-2 [stroke-linecap:round]">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 8v4M12 16h.01" />
              </svg>
              {__(':title could not load', { title: widget.name })}
            </p>
            <p className="text-xs text-muted-foreground">{__('The other widgets are not affected.')}</p>
            {Renderer !== undefined && (
              <Button
                variant="outline"
                size="sm"
                className="mt-1"
                onClick={() => {
                  load();
                }}
              >
                {__('Try again')}
              </Button>
            )}
          </div>
        ) : loading ? (
          skeleton
        ) : (
          // A lazy renderer, such as a chart, keeps the skeleton up while its chunk loads.
          <Suspense fallback={skeleton}>
            <WidgetMeta value={meta}>
              <Renderer
                widget={widget}
                value={value?.value ?? null}
                sort={sort}
                onSort={(next) => {
                  setSort(next);
                  load(range, choice, next, true);
                }}
              />
            </WidgetMeta>
          </Suspense>
        )}
      </div>
    </Card>
  );
}
