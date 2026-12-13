import type { ActionList } from '../actions/types';
import type { SafeHtml } from '@lathephp/core';
import type { ConditionData } from './conditions';

/** A field as the server describes it: its schema, the same in every context. */
export interface FieldSchema {
  key: string;
  attribute: string;
  label: string;
  component: string;
  sortable: boolean;
  computed: boolean;
  nullable: boolean;
  stacked: boolean;
  fullWidth: boolean;
  columnSpan: number | null;
  indexWidth: number | null;
  borderless: boolean;
  compact: boolean;
  textAlign: 'left' | 'center' | 'right';
  placeholder: string | null;
  help: string | null;
  helpWidth: number | string | null;
  wrapping: boolean;
  section: string | null;
  autocomplete: string | null;
  readonly?: boolean;
  required?: boolean;
  visibleWhen?: ConditionData | null;
  requiredWhen?: ConditionData | null;
  readonlyWhen?: ConditionData | null;
  immutable?: boolean;
  /** A successful inline save reloads the list's rows, tab counts and summaries. */
  refreshesTable?: boolean;
  meta: Record<string, unknown>;
  [option: string]: unknown;
}

/** An index cell: the value and the text shown when no component draws it. */
export interface Cell {
  value: unknown;
  display: string;
  /** A dateTime cell's moment as wall time Y-m-d\TH:i in the user's zone, null when empty. */
  localValue?: string | null;
  /** The record's own options, when the field's options closure takes the record. */
  options?: { value: string; label: string }[];
  /** A list cell's tooltip, from the field's tooltip(). */
  tooltip?: string;
  /** The field's limit(), sent only with a text past it, which a list table cell cuts there. */
  limit?: number;
  /** The field's cellTone() for this record: success, info, warning, danger or neutral. */
  tone?: string;
  /** Sent as true when the field's bold() holds for this record. */
  bold?: true;
  /** The field's linkTo() for this record: relative, http or https. */
  url?: string;
  /** Sent as true when the link opens in a new tab (openInNewTab()). */
  newTab?: true;
  /** The stale token of the record this cell writes to, when that is not the row's (a dotted field). */
  updatedAt?: string;
  /** The server marks a cell it will not let this list edit. */
  readOnly?: true;
}

/** A field on the detail page: its schema plus the record's cell. */
export type DetailFieldData = FieldSchema & Cell;

/** A field on a form: its schema plus the starting value. */
export type FormFieldData = FieldSchema & { value: unknown };

export interface PanelBlock {
  type: 'panel';
  attribute: string;
  name: string;
  fields: string[];
  toolbar: boolean;
  collapsible: boolean;
  collapsed: boolean;
  hideHeading: boolean;
  headingInCard: boolean;
  help: SafeHtml | null;
  limit: number | null;
  columns: number | null;
  columnSpan: number | null;
  borderless: boolean;
  /** The section fits the record (hideFromDetail()): the record page draws it as a card of its own. */
  ownCard?: boolean;
}

export interface GridBlock {
  type: 'grid';
  columns: number;
  items: LayoutBlock[];
}

export interface TabData {
  attribute: string;
  label: string;
  icon: string | null;
  badge: string | null;
  badgeType: 'info' | 'success' | 'warning' | 'danger' | null;
  columns: number | null;
  borderless: boolean;
  items: LayoutBlock[];
}

export interface TabGroupBlock {
  type: 'tab-group';
  attribute: string;
  label: string | null;
  queryKey: string;
  activeTab: number;
  vertical: boolean;
  contained: boolean;
  columnSpan: number | null;
  tabs: TabData[];
}

/** A relation panel field or a hasOne field, drawn as a block of its own on detail pages. */
export interface RelationBlock {
  type: 'relation-field' | `has-one-${string}`;
  key: string;
  field: FieldSchema;
}

/** The schema of a relation field, as a relation block carries it. */
export interface RelationFieldSchema extends FieldSchema {
  kind: string;
  relationship: string;
  /** The related Resource's uriKey. */
  resource: string;
  singularLabel: string;
  pluralLabel: string;
  collapsible: boolean;
  collapsed: boolean;
  withCount: boolean;
  perPageOptions: number[] | null;
  /** A save, attach or detach in the panel reloads the record page's own fields. */
  refreshesRecord?: boolean;
  /** Set by asThread(): the panel draws as a thread, its entries by the related model's author relation. */
  thread?: { author: string } | null;
}

export type LayoutBlock = PanelBlock | GridBlock | TabGroupBlock | RelationBlock;

export interface Breadcrumb {
  label: string;
  href: string | null;
}

/** The part of the index payload that describes the Resource. */
export interface RecordResource {
  uriKey: string;
  label: string;
  singularLabel: string;
  abilities: { create: boolean };
  [key: string]: unknown;
}

/** A resource plugin placed on the record's detail page; the meta keys the plugin set come along. */
export interface ResourcePluginEntry {
  component: string;
  name: string;
  [meta: string]: unknown;
}

export interface DetailRecord {
  id: string | number;
  title: string;
  subtitle: string;
  /** The field keys the header shows: a badge beside the title and the meta line. */
  header?: { badge: string | null; meta: string | null };
  /** The key of the field the title reads, which the Details card leaves out; null for a computed title. */
  titleKey?: string | null;
  /** The related count of each withCount relation field, by field key. */
  counts?: Record<string, number>;
  /** Whether the record keeps an action log the viewer may read, which its History card lists. */
  history?: boolean;
  avatar: { url: string | null; initials: string | null; rounded: boolean } | null;
  fields: DetailFieldData[];
  layout: LayoutBlock[];
  resourcePlugins?: ResourcePluginEntry[];
  abilities: { view: boolean; update: boolean; delete: boolean; replicate: boolean; restore: boolean; forceDelete: boolean; impersonate?: boolean };
  trashed: boolean;
}

/** The detail page props. The record nests so no key shadows a shared prop such as layout. */
export interface DetailProps {
  resource: RecordResource;
  record: DetailRecord;
  breadcrumbs: Breadcrumb[];
  /** The actions shown on detail, each flagged for this record. */
  actions?: ActionList;
}

export interface FormPayload {
  fields: FormFieldData[];
  layout: LayoutBlock[];
  defaults?: Record<string, unknown>;
  borderless?: boolean;
  updatedAt?: string | null;
}

export interface FormProps {
  resource: RecordResource;
  mode: 'create' | 'update' | 'replicate';
  id: string | number | null;
  title: string;
  breadcrumbs: Breadcrumb[];
  form: FormPayload;
  submitLabel: string;
}
