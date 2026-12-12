import type { CSSProperties } from 'react';
import type { ActionList } from '../actions/types';
import type { FieldSchema, FormFieldData } from '../fields/types';
import type { Cell } from '../table/cells';
import type { FilterValue } from './useIndexState';

export interface Column {
  key: string;
  label: string;
  component: string;
  sortable: boolean;
  /** The token this column answers to in ?sort=, `customer.name` for the `customer` cell. */
  sortKey: string;
  /** The cell saves in place (inline()). */
  inline?: boolean;
  /** A lens cell that saves to its own record through the lens (inlineRecord()); the server authorizes it. */
  inlineRecord?: boolean;
  textAlign?: 'left' | 'center' | 'right';
  wrapping?: boolean;
  /** Sent only when the user saved a column choice; missing means not pinned. */
  pinned?: boolean;
}

/** How a column stays in view as the table scrolls sideways: its sticky class and start offset. */
export interface ColumnPin {
  className: string;
  style?: CSSProperties;
}

/** A user's saved columns of an index, as the server cleaned them against the code's columns. */
export interface ColumnChoice {
  order: string[];
  hidden: string[];
  pinned: string[];
}

export interface LensEntry {
  uriKey: string;
  name: string;
  /** A lens of grouped rows, which keeps the Resource's tabs. */
  grouped?: true;
}

export interface Row {
  id: number | string;
  title: string;
  cells: Record<string, Cell | undefined>;
  abilities: Record<string, boolean>;
  /** Sent only by a soft-deleting Resource. */
  trashed?: boolean;
  /** The actions the user may run on this row, by uriKey. */
  actions?: string[];
  /** The stale-edit token an inline save sends back; sent when a column is inline. */
  updatedAt?: string | null;
  /** Present while the rows are grouped. */
  group?: RowGroup;
  /** The row's tone from the Resource's rowTone(); absent for none. */
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'muted';
}

export interface FilterOption {
  label: string;
  value: string;
}

export interface AvailableFilter {
  key: string;
  name: string;
  /** select-filter, multi-select-filter, boolean-filter, range-filter, date-filter or form-filter. */
  component: string;
  /** Null for a remote picker, which pages its options from the server. */
  options: FilterOption[] | null;
  remote: boolean;
  immediate: boolean;
  placement: string;
  default: unknown;
  /** A range filter's inputs show the stored value divided by this, such as 100 for cents. */
  scale?: number;
  /** Whether a range filter takes the strict sides gt and lt, which the filter bar's >n and <n write. */
  strict?: boolean;
  /** A form filter's inputs, each as the create form draws it, its value the default. */
  fields?: FormFieldData[];
  /** A rule filter's constraints, each a column its rules may test. */
  constraints?: RuleConstraint[];
  /** The most rules a rule filter takes, its groups' rules counted. */
  maxRules?: number;
}

/** A column a rule filter's rule tests, with the operators its type takes. */
export interface RuleConstraint {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'select' | 'boolean';
  operators: string[];
  options: FilterOption[] | null;
  /** A number in this currency is typed in major units. */
  currency: string | null;
}

/** A filter as the index sends it, with its key and value kind in the filter bar. */
export interface IndexFilter extends AvailableFilter {
  /** The filter's key in the filter bar, as in status:paid. */
  token: string;
  kind: 'select' | 'multiple' | 'range' | 'date' | 'boolean' | 'relation' | 'text';
}

/** What the panel hands each filter control, keyed by the server's component name. */
export interface FilterControlProps {
  filter: AvailableFilter;
  value: FilterValue | undefined;
  onChange: (value: FilterValue) => void;
  /** The filters endpoint of the Resource; a remote picker reads `{endpoint}/{key}/options`. */
  endpoint: string;
  resource: string;
}

export interface ResourceDefinition {
  debounce: number;
  paginationType: 'links' | 'simple' | 'load-more';
  clickAction: 'detail' | 'edit' | 'select' | 'preview' | 'ignore';
  /**
   * Where Edit opens the form: its own page, a dialog over the page, or a sheet from the right.
   * Optional, because a plugin's table passes core's ResourceMeta, which does not name it; absent means the page.
   */
  editIn?: 'page' | 'modal' | 'sheet';
  /** Seconds between table reloads, null for none. */
  polling: number | null;
  showPollingToggle: boolean;
  tableStyle: 'default' | 'tight';
  showColumnBorders: boolean;
  softDeletes: boolean;
  savedTabs: boolean;
  /** False when the list never offers "Select all N" and the server refuses a select-all-matching selection; absent means offered. */
  selectAllMatching?: boolean;
  /** The most rows the list counts, and so the most an All page may hold. */
  countCap?: number;
}

export interface RowGroup {
  /** One stable string per group value; `__lathe_null__` for null. */
  key: string;
  title: string;
  description: string | null;
}

export interface Groups {
  available: { id: string; label: string }[];
  active: { id: string; direction: 'asc' | 'desc'; collapsible: boolean } | null;
}

export interface IndexProps {
  resource: {
    uriKey: string;
    label: string;
    singularLabel: string;
    perPageOptions: (number | 'all')[];
    searchable: boolean;
    /** A lens's own placeholder for the search box, when its rows are not the Resource's. */
    searchPlaceholder?: string;
    softDeletes: boolean;
    abilities: { create: boolean };
    /** Some column is summarized, so the deferred summaries will not be null. */
    hasSummaries?: boolean;
    definition: ResourceDefinition;
    /** The Resource's withMeta() values. */
    meta?: Record<string, unknown>;
    /** What the Resource's additionalInformation() returns for this request. */
    extra?: Record<string, unknown>;
  };
  table: {
    columns: Column[];
    /** The column of the Resource's title attribute, which links the record; null when the title is no column. */
    titleColumn?: string | null;
    sortKeys: string[];
    rows: Row[];
    rowKey: string;
    /** The actions a row's menu lists; a row's own actions may also name ones that run on ticked rows only. */
    rowMenuActions?: string[];
    /** Null when the user saved no choice; the error page sends neither this nor allColumns. */
    columnChoice?: ColumnChoice | null;
    /** Whether the user left the preview panel open on this Resource's list. */
    previewOpen?: boolean;
    /** Every index column in code order; empty on a lens, which has no picker. One the code hides until ticked says so. */
    allColumns?: { key: string; label: string; hiddenByDefault?: boolean }[];
    /** The columns a row's card shows below 768 px; a null title means the row's own title. */
    phoneCard?: { title: string | null; badge: string | null; value: string | null; meta: string | null };
    /** The select field whose options are the Board's columns; null on a lens or a Resource without a board. */
    board?: { field: FieldSchema; noValue: boolean } | null;
    /** The layout this user last chose for the list, used when the URL names none. */
    layout?: 'table' | 'board';
  };
  /** The open lens; null on the plain index. */
  lens?: LensEntry | null;
  /** The lenses the user may see. */
  lenses?: LensEntry[];
  state: { page: number; perPage: number | 'all'; hasMorePages: boolean; sort: string };
  filters?: {
    available: IndexFilter[];
    applied: Record<string, unknown>;
    /** The option labels of the applied remote filters, by filter key then value; the URL holds only the values. */
    labels?: Record<string, Record<string, string> | undefined>;
    /** The whole chip text of each applied filter that writes its own, by filter key; a filter not named here keeps the client's chip text. */
    indications?: Record<string, string>;
  };
  /** Filter keys in the URL that the Resource no longer declares; the server dropped them. */
  staleFilters?: string[];
  /** Null when the Resource counts nothing. */
  count?: Count | null;
  /** The actions of the index, metadata only. */
  actions?: ActionList;
  /** A bad URL parameter: the page shows its message in place of the rows. */
  error?: { key: string; message: string };
  /** Deferred; null when no field is summarized. */
  summaries?: Summaries | null;
  /** The page for a bad URL parameter sends no saved tabs. */
  tabs?: Tabs;
  /** Deferred: the badges keyed by tab key, and by `saved:{id}` for a saved tab. */
  tabCounts?: Record<string, TabCount | undefined>;
  /** Missing on the error page, which reads no rows. */
  groups?: Groups;
}

export type BadgeType = 'info' | 'success' | 'warning' | 'danger';

export interface Tab {
  key: string;
  name: string;
  icon: string | null;
  badge: string | number | null;
  badgeType: BadgeType | null;
  /** The badge arrives with the deferred tabCounts. */
  deferredBadge?: boolean;
}

export interface SavedTab {
  id: number;
  name: string;
  badgeType: BadgeType | null;
  showCount: boolean;
  /** The Resource's filters or sorts changed since the save; filters and sort are what still applies. */
  stale: boolean;
  filters: Record<string, unknown>;
  /** The saved search. */
  q?: string | null;
  sort: string | null;
}

export interface Tabs {
  items: Tab[];
  active: string | null;
  saved?: SavedTab[];
  activeSaved?: number | null;
}

export interface TabCount {
  count?: Count;
  badge?: string | number | null;
}

export interface SummaryValue {
  /** Null when the summary hides its label. */
  label: string | null;
  value: string | null;
}

/** Footer totals keyed by column. allRecords is null above the count cap, page when one page holds every row. */
export interface Summaries {
  allRecords: Record<string, SummaryValue[] | undefined> | null;
  page: Record<string, SummaryValue[] | undefined> | null;
  message: string | null;
  /** The subtotals of the groups on the page, by group key, while the rows are grouped. */
  groups?: Record<string, Record<string, SummaryValue[] | undefined> | undefined>;
}

export interface Count {
  value: number;
  exact: boolean;
  capped: boolean;
  estimated: boolean;
}

/** One page of a Board column, in the list's order. */
export interface BoardPage {
  rows: Row[];
  hasMore: boolean;
}

/** Each Board column's capped count; null is the No value column. */
export interface BoardCounts {
  columns: { value: string | null; count: Count }[];
}
