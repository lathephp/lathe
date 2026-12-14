import { Head, router, usePage } from '@inertiajs/react';
import { request, useLathe, useTranslation } from '@lathephp/core';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { Suspense, useEffect, useEffectEvent, useRef, useState } from 'react';
import { AfterDelay, skeletonBar } from '../lib/instant';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/ToggleGroup';
import { AddPanel, CustomizeBanner, CustomizeHeader, EditCardHeader, preloadCustomize } from '../widgets/customize/lazy';
import type { FormFieldData } from '../fields/types';
import { DashboardFilters } from '../widgets/DashboardFilters';
import type { DashboardFilterValues, LayoutDraft, WidgetDescriptor } from '../widgets/types';
import { dashboardPairs } from '../widgets/useWidgetValue';
import { WidgetGrid } from '../widgets/WidgetGrid';
import { PageHeader } from '../layout/PageHeader';

export interface DashboardPayload {
  uriKey: string;
  name: string;
  description: string | null;
  icon: string | null;
  showRefreshButton: boolean;
  /** False hides Customize. */
  customizable: boolean;
  /** Whether the user saved a layout of this dashboard. */
  customized: boolean;
  /** The header's range options; empty hides the picker. */
  ranges: RangeOption[];
  /** The picked range, from ?range=; null without options. */
  range: number | string | null;
  /** The filter fields' schemas, each with its current value; missing when the dashboard declares none. */
  filters?: FormFieldData[];
  /** The filter values that hold something, by attribute; missing when the dashboard declares no filters. */
  filterValues?: DashboardFilterValues;
}

interface RangeOption {
  value: number | string;
  label: string;
}

// A shell command, so it is never translated.
const widgetCommand = 'php artisan lathe:widget TotalUsers --type=value';

interface DashboardProps {
  dashboard: DashboardPayload;
  /** The cards shown, in the user's order and at their saved sizes. */
  widgets: WidgetDescriptor[];
  /** The cards the user hid; missing from a page an older build rendered. */
  hiddenWidgets?: WidgetDescriptor[];
}

/** An instant visit renders the page with its title alone, then the server's props arrive. */
export default function Dashboard(props: DashboardProps | { title: string; dashboard?: undefined }) {
  return props.dashboard === undefined ? <DashboardSkeleton title={props.title} /> : <DashboardPage {...props} />;
}

function DashboardPage({ dashboard, widgets, hiddenWidgets = [] }: DashboardProps) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const page = usePage();
  // The cards' reload functions, for the header's Refresh button.
  const [reloads] = useState(() => new Set<() => void>());
  const [updatedAt, setUpdatedAt] = useState(() => Date.now());
  const range = dashboard.range === null ? undefined : String(dashboard.range);
  // Customize mode's unsaved layout; null outside it. The grid shows it live.
  const [draft, setDraft] = useState<LayoutDraft | null>(null);
  const shown = draft?.shown ?? widgets;
  const change = (update: (current: LayoutDraft) => LayoutDraft) => {
    setDraft((current) => (current === null ? null : update(current)));
  };
  const customize = async () => {
    await preloadCustomize();
    setDraft({ shown: widgets, hidden: hiddenWidgets });
  };

  // The pick goes into the URL without a server visit: the cards refetch through their own endpoint.
  const pick = (value: number | string) => {
    if (String(value) === range) {
      return;
    }

    const url = new URL(page.url, window.location.origin);
    url.searchParams.set('range', String(value));
    setUpdatedAt(Date.now());
    router.replace({
      url: url.pathname + url.search,
      props: (current) => ({ ...current, dashboard: { ...(current.dashboard as DashboardPayload), range: value } }),
      preserveState: true,
      preserveScroll: true,
    });
  };
  // The values move into the URL and the saved row without a server visit, as the range does.
  const filterValues = dashboard.filterValues ?? {};
  const putFilters = (next: DashboardFilterValues, withValues: boolean) => {
    const url = new URL(page.url, window.location.origin);
    [...url.searchParams.keys()]
      .filter((key) => key.startsWith('dashboard['))
      .forEach((key) => {
        url.searchParams.delete(key);
      });
    dashboardPairs(next).forEach(([key, value]) => {
      url.searchParams.append(key, value);
    });
    router.replace({
      url: url.pathname + url.search,
      // Props make it a visit of the browser's alone; a restore keeps the page's props as they are.
      props: (current) =>
        withValues
          ? {
              ...current,
              dashboard: {
                ...(current.dashboard as DashboardPayload),
                filters: dashboard.filters?.map((field) => ({ ...field, value: next[field.attribute] ?? null })),
                filterValues: next,
              },
            }
          : current,
      preserveState: true,
      preserveScroll: true,
    });
  };
  const saveFilters = (next: DashboardFilterValues) => {
    setUpdatedAt(Date.now());
    putFilters(next, true);
    const url = `${apiPath}/dashboards/${dashboard.uriKey}/filters`;
    void request(url, Object.keys(next).length === 0 ? { method: 'DELETE' } : { method: 'PUT', body: { filters: next } }).catch(() => undefined);
  };
  const changeFilter = (attribute: string, value: string | string[] | undefined) => {
    const next = Object.fromEntries(Object.entries(filterValues).filter(([key]) => key !== attribute));
    saveFilters(value === undefined ? next : { ...next, [attribute]: value });
  };
  // Saved values the URL does not name show in the URL, so a link copied from here shows the same figures.
  const restore = useEffectEvent(() => {
    if (Object.keys(filterValues).length > 0 && ![...new URL(page.url, window.location.origin).searchParams.keys()].some((key) => key.startsWith('dashboard['))) {
      putFilters(filterValues, false);
    }
  });

  useEffect(() => {
    restore();
  }, [dashboard.uriKey]);
  const refresh = () => {
    setUpdatedAt(Date.now());
    reloads.forEach((reload) => {
      reload();
    });
  };

  return (
    <div className={draft === null ? 'space-y-5' : 'space-y-4'}>
      <Head title={dashboard.name} />
      {/* A container, so a header too narrow for one row puts the range strip on a row of its own (app.css). */}
      <div className="lathe-dashboard-header">
        <PageHeader
          title={dashboard.name}
          badge={
            draft !== null && (
              <span className="inline-flex h-[22px] shrink-0 items-center rounded-md bg-primary-subtle px-2 text-xs font-semibold text-primary-subtle-foreground">
                {__('Editing layout')}
              </span>
            )
          }
          subtitle={dashboard.description !== null && <p className="lathe-page-subtitle">{dashboard.description}</p>}
          actions={
            // The canvas spaces the header's controls 12 px apart, wider than the header's own gap (app.css).
            <div className="lathe-dashboard-actions">
              {draft !== null && (
                <Suspense fallback={null}>
                  <CustomizeHeader
                    uriKey={dashboard.uriKey}
                    draft={draft}
                    onDone={() => {
                      setDraft(null);
                    }}
                  />
                </Suspense>
              )}
              {draft === null && widgets.length > 0 && (
                <>
                  <UpdatedAgo at={updatedAt} />
                  <Button variant="outline" size="icon" aria-label={__('Refresh')} className="text-muted-foreground max-md:order-last" onClick={refresh}>
                    <RefreshCw aria-hidden="true" className="size-4" />
                  </Button>
                  {dashboard.ranges.length > 0 && <RangePicker ranges={dashboard.ranges} value={range} onPick={pick} />}
                </>
              )}
              {/* A user who hid every card still has a saved layout, and Customize to undo it. */}
              {draft === null && dashboard.customizable && (widgets.length > 0 || hiddenWidgets.length > 0 || dashboard.customized) && (
                // A phone shows Customize as an icon, so the range keeps its row and the button stays reachable.
                <Button
                  variant="outline"
                  className="max-md:px-2.5"
                  onPointerEnter={() => {
                    void preloadCustomize();
                  }}
                  onClick={() => {
                    void customize();
                  }}
                >
                  <SlidersHorizontal aria-hidden="true" className="size-4 md:hidden" />
                  <span className="max-md:sr-only">{__('Customize')}</span>
                </Button>
              )}
            </div>
          }
        />
      </div>
      {draft === null && widgets.length > 0 && dashboard.filters !== undefined && dashboard.filters.length > 0 && (
        <DashboardFilters
          fields={dashboard.filters}
          values={filterValues}
          onChange={changeFilter}
          onClear={() => {
            saveFilters({});
          }}
        />
      )}
      {draft !== null && (
        <Suspense fallback={null}>
          <CustomizeBanner />
        </Suspense>
      )}
      {(shown.length > 0 || draft !== null) && (
        // One wrapper in both modes, so the grid keeps its cards, and their values, on entering Customize.
        // A container, so in Customize the cards take the same columns as in view mode though the tray sits beside them.
        <div className="@container flex flex-col gap-5 xl:flex-row xl:items-start">
          <div className="min-w-0 flex-1">
            <WidgetGrid
              widgets={shown}
              valueUrl={`${apiPath}/dashboards/${dashboard.uriKey}/widgets`}
              range={range}
              dashboardFilters={dashboard.filterValues}
              reloads={reloads}
              menus
              edit={
                draft === null
                  ? undefined
                  : (widget) => (
                      <Suspense fallback={null}>
                        <EditCardHeader widget={widget} draft={draft} change={change} />
                      </Suspense>
                    )
              }
            />
          </div>
          {draft !== null && (
            <Suspense fallback={null}>
              <AddPanel name={dashboard.name} draft={draft} change={change} />
            </Suspense>
          )}
        </div>
      )}
      {shown.length === 0 && draft === null && hiddenWidgets.length > 0 && (
        <div data-slot="empty" className={emptyClass}>
          <p data-slot="empty-description" className="cn-empty-description">
            {__('Every widget on this dashboard is hidden. Press Customize to add them back.')}
          </p>
        </div>
      )}
      {shown.length === 0 && draft === null && hiddenWidgets.length === 0 && (
        <div data-slot="empty" className={emptyClass}>
          <div data-slot="empty-title" className="cn-empty-title cn-font-heading">
            {__('No widgets yet')}
          </div>
          <p>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground" dir="ltr">
              {widgetCommand}
            </code>
          </p>
          <p>
            <a className="underline underline-offset-4" href="https://lathephp.com/docs/widgets" rel="noopener noreferrer" target="_blank">
              {__('Read the widget docs')}
            </a>
          </p>
        </div>
      )}
    </div>
  );
}

// The kit Empty's classes, written out: the dashboard paints on first load, which the kit stays out of.
const emptyClass = 'cn-empty flex w-full min-w-0 flex-1 flex-col items-center justify-center text-center text-balance text-sm text-muted-foreground';

/** The header's segmented range control; below 768 px it takes a full-width row of its own. */
function RangePicker({ ranges, value, onPick }: { ranges: RangeOption[]; value: string | undefined; onPick: (value: number | string) => void }) {
  const { __ } = useTranslation();
  // A fade at each edge that has more to scroll, so a clipped "12 months" reads as scrollable.
  const [fade, setFade] = useState({ start: false, end: false });
  const strip = useRef<HTMLDivElement>(null);

  const measure = (element: HTMLElement) => {
    const start = element.scrollLeft > 0;
    const end = Math.ceil(element.scrollLeft) + element.clientWidth < element.scrollWidth - 1;
    setFade((now) => (now.start === start && now.end === end ? now : { start, end }));
  };

  useEffect(() => {
    const element = strip.current;

    if (element === null) {
      return;
    }

    measure(element);

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(() => {
      measure(element);
    });
    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <ToggleGroup
      ref={strip}
      aria-label={__('Range')}
      data-fade-start={fade.start ? '' : undefined}
      data-fade-end={fade.end ? '' : undefined}
      onScroll={(event) => {
        measure(event.currentTarget);
      }}
      className="grid auto-cols-fr grid-flow-col max-md:auto-cols-[minmax(max-content,1fr)] max-md:w-auto max-md:flex-1 max-md:overflow-x-auto max-md:[mask-image:linear-gradient(to_right,rgb(0_0_0/var(--fade-start,1)),#000_1.5rem,#000_calc(100%-1.5rem),rgb(0_0_0/var(--fade-end,1)))] max-md:data-fade-end:[--fade-end:0] max-md:data-fade-start:[--fade-start:0] md:inline-grid"
    >
      {ranges.map((option) => (
        <ToggleGroupItem
          key={String(option.value)}
          pressed={String(option.value) === value}
          size="default"
          className="max-md:h-9 max-md:text-sm"
          onClick={() => {
            onPick(option.value);
          }}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** "Updated ... ago" for the last pick or Refresh, rewritten each minute. */
function UpdatedAgo({ at }: { at: number }) {
  const { __ } = useTranslation();
  const [now, setNow] = useState(at);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 60_000);

    return () => {
      clearInterval(timer);
    };
  }, []);

  const minutes = Math.floor(Math.max(0, now - at) / 60_000);

  return (
    <span className="hidden text-xs text-muted-foreground md:inline">
      {minutes === 0 ? __('Updated just now') : __('Updated :count min ago', { count: minutes })}
    </span>
  );
}

/** The page before its props arrive: its title and frames where widgets go, since the widgets come with the page. */
function DashboardSkeleton({ title }: { title: string }) {
  return (
    <AfterDelay>
      <Head title={title} />
      <div aria-busy="true" className="space-y-5">
        <PageHeader title={title} />
        <div aria-hidden="true" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((frame) => (
            <Card key={frame} data-skeleton-frame="" className="h-32 gap-0 p-4">
              <div data-slot="skeleton" className={`h-3 w-24 ${skeletonBar}`} />
              <div data-slot="skeleton" className={`mt-4 h-8 w-32 ${skeletonBar}`} />
            </Card>
          ))}
        </div>
      </div>
    </AfterDelay>
  );
}
