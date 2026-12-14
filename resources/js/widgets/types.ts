/** A card without its value, as Widget::descriptor() sends it. Each type adds its own options. */
export interface WidgetDescriptor {
  name: string;
  uriKey: string;
  component: string;
  width: string;
  columns: number;
  height: 'fixed' | 'double' | 'dynamic';
  help: string | null;
  helpWidth: number | string;
  refreshEvery: number;
  refreshWhenActionsRun: boolean;
  refreshWhenFiltersChange: boolean;
  onlyOnDetail: boolean;
  requestsValue: boolean;
  ranges: { value: number | string; label: string }[];
  /** Whether the card downloads as CSV, on a dashboard. */
  csv?: boolean;
  /** On a dashboard: the filter keys the card reads, sent only when there are some. */
  dashboardFilters?: string[];
  /** The card's own choice: its options and the current one, sent only when the card has some. */
  choices?: { value: string; label: string }[];
  choice?: string;
  [option: string]: unknown;
}

/** A dashboard's filter values by attribute: a string, or a list for a multi-select. */
export type DashboardFilterValues = Record<string, string | string[]>;

/** Customize mode's unsaved layout: the shown cards in order, at their draft sizes, and the hidden ones. */
export interface LayoutDraft {
  shown: WidgetDescriptor[];
  hidden: WidgetDescriptor[];
}

/** A value response and a deferred value prop: {name, uriKey, component, value}. */
export interface WidgetValue {
  name: string;
  uriKey: string;
  component: string;
  value: unknown;
  /** On a dashboard: the card's own range, when it does not offer the one picked. */
  fallbackRange?: { value: number | string; label: string };
  /** Where the card's Open records goes, when the user may list those records. */
  link?: string;
  /** On a Resource index: what narrows the list the card follows, a tab's name or Filtered. */
  scope?: string;
}

/** A table card's sort: a sortable column's key and its direction. */
export interface TableSort {
  key: string;
  direction: 'asc' | 'desc';
}

/** What every renderer gets: the card and the value field of its response, and the card's sort, which a table reads and sets. */
export interface WidgetRendererProps {
  widget: WidgetDescriptor;
  value: unknown;
  sort?: TableSort | null;
  /** Refetches the card in this sort. */
  onSort?: (sort: TableSort) => void;
}

/** How a number shows, shared by the value and progress results. */
export interface NumberDisplay {
  prefix: string | null;
  suffix: string | null;
  suffixInflection: boolean;
  format: string | Intl.NumberFormatOptions | null;
}

export interface ValueResult extends NumberDisplay {
  value: number | null;
  previous: number | null;
  change: number | null;
  previousLabel: string | null;
  allowZeroResult: boolean;
  copyable: boolean;
  lowerIsBetter?: boolean;
  /** The line under the figure, sent only when the card has one. */
  description?: string;
  /** The numbers of the line under the figure, sent only when the card has one. */
  sparkline?: number[];
}

export interface ProgressResult extends NumberDisplay {
  value: number;
  target: number;
  percentage: number;
  avoid: boolean;
  color: 'primary' | 'info' | 'destructive' | 'warning' | 'success';
  caption: string;
}
