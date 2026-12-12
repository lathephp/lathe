import { Link, router, usePage } from '@inertiajs/react';
import { ApiError, QueryClientProvider, queryClient, request, toast, useLathe, useQuery, useTranslation } from '@lathephp/core';
import { Button, Card } from '@lathephp/ui';
import { ChevronDown, Plus } from 'lucide-react';
import { lazy, Suspense, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { stringValue } from '../fields/registry';
import type { FieldSchema, RelationFieldSchema } from '../fields/types';
import { EmptyState } from '../index/EmptyState';
import { InlineCell } from '../index/InlineCell';
import type { InlineReply } from '../index/inlineSave';
import { type BarHost, FilterBar } from '../index/FilterBar';
import { filterVisits } from '../index/FilterChips';
import { countText } from '../index/countText';
import { Pagination } from '../index/Pagination';
import { alignClass, cursorCell, editsInline, HeaderCell, inlineName, nextSort, rowClass } from '../index/ResourceTable';
import type { IndexFilter } from '../index/types';
import { applyChanges, type IndexUrlState } from '../index/useIndexState';
import { useRowSelection } from '../index/useRowSelection';
import { Modal, ModalFooter, ModalHeader, ModalTitle } from '../components/Modal';
import { Badge } from '../components/ui/Badge';
import { buttonClass, CollapsibleTrigger } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { cn } from '../lib/cn';
import { TableCell } from '../table/cells';
import { useGrid } from '../table/useGrid';
import type { SharedProps } from '../types';
import { AttachRelationModal } from './AttachRelationModal';
import { UpdatePivotModal } from './UpdatePivotModal';
import { useRelationActions } from './useRelationActions';
import { searchParams, useRelateFlags, useRelationIndex, type RelationRow } from './useRelationIndex';

// The pivot action menu loads only for a panel that offers pivot actions.
const PivotActionMenu = lazy(() => import('../actions/PivotActionMenu').then((module) => ({ default: module.PivotActionMenu })));

/** The relation kinds whose panel creates a child through `via`; a through or pivot relation has no foreign key to lock. */
const creatingKinds = ['hasMany', 'morphMany'];

/** The relation kinds whose rows sit on a join table, so the panel attaches, edits the pivot and detaches. */
const pivotKinds = ['belongsToMany', 'morphToMany', 'morphedByMany'];

// A click on these does its own thing, never the row's link.
const ownClick = 'a, button, input, label, select';

/**
 * A row's React key: its id, and how many rows above share it. A record attached twice to a pivot
 * table with no id column comes back twice under one id, and a repeated key left a row behind.
 */
function rowKey(rows: RelationRow[], position: number): string {
  const id = rows[position]?.id;
  const above = rows.slice(0, position).filter((row) => row.id === id).length;

  return above === 0 ? String(id) : `${String(id)}#${String(above)}`;
}

interface RelationPanelProps {
  /** The record whose detail page holds the panel. */
  parent: { uriKey: string; id: string | number };
  field: RelationFieldSchema;
  /**
   * Set when the panel fills a tab of the detail page's main card: the card draws the frame, the
   * tab names the panel, and the panel's buttons go into `actions` at the end of the tab row
   * (null while the tab is not the open one). `onCount` hears the related count each time the
   * unfiltered rows load, so the tab's badge follows an attach or a detach.
   */
  tab?: { actions: HTMLElement | null; onCount?: (count: number) => void };
}

/**
 * A relation field's rows on a detail page, read from the sub-resource endpoint. Search, sort,
 * filters and paging change only the request, never the page. A folded panel loads nothing.
 */
export function RelationPanel({ parent, field, tab }: RelationPanelProps) {
  const [open, setOpen] = useState(!field.collapsed);
  const bodyId = useId();

  return (
    // The panel reads through the shared client even where no provider wraps the page.
    <QueryClientProvider client={queryClient}>
      <section aria-label={field.label} className={tab === undefined ? 'space-y-2' : undefined}>
        {open ? (
          <PanelBody parent={parent} field={field} bodyId={bodyId} onToggle={setOpen} tab={tab} />
        ) : (
          <>
            <Heading field={field} open={false} bodyId={bodyId} count={null} onToggle={setOpen} />
            <div id={bodyId} hidden />
          </>
        )}
      </section>
    </QueryClientProvider>
  );
}

function Heading({ field, open, bodyId, count, onToggle }: { field: RelationFieldSchema; open: boolean; bodyId: string; count: string | null; onToggle: (open: boolean) => void }) {
  const badge = count === null ? null : <Badge variant="secondary">{count}</Badge>;

  return (
    <h2 className="flex items-center gap-2 text-base font-semibold">
      {field.collapsible ? (
        <CollapsibleTrigger
          open={open}
          aria-controls={bodyId}
          className="flex items-center gap-1"
          onClick={() => {
            onToggle(!open);
          }}
        >
          <ChevronDown aria-hidden="true" className={cn('size-4 transition-transform', !open && '-rotate-90 rtl:rotate-90')} />
          {field.label}
        </CollapsibleTrigger>
      ) : (
        field.label
      )}
      {badge}
    </h2>
  );
}

function PanelBody({ parent, field, bodyId, onToggle, tab }: RelationPanelProps & { bodyId: string; onToggle: (open: boolean) => void }) {
  const { __ } = useTranslation();
  const { basePath, apiPath } = useLathe();
  const { tableStyle } = usePage<SharedProps>().props;
  // The rows take the list's height at the panel's density.
  const bodyRow = rowClass(tableStyle.density, tableStyle.striped);
  const [state, setState] = useState<IndexUrlState>({});
  // The tab's own wait for a chip change, so another tab's change never drops it.
  const [visits] = useState(filterVisits);
  const perPageId = useId();
  const detachTitleId = useId();
  const [attaching, setAttaching] = useState(false);
  const [editing, setEditing] = useState<RelationRow | null>(null);
  const [detaching, setDetaching] = useState<RelationRow | null>(null);
  const actions = useRelationActions(parent.uriKey, parent.id, field.relationship, field.refreshesRecord === true);
  const selection = useRowSelection();
  const grid = useRef<HTMLTableElement>(null);
  // Cells and tokens an inline save sent back, by related record, over the row the panel had loaded; a reload's newer row wins.
  const [saved, setSaved] = useState<Record<string, { over: RelationRow; cells: RelationRow['cells']; updatedAt: string | null | undefined }>>({});
  const index = useRelationIndex(parent.uriKey, parent.id, field.relationship, state);
  const flags = useRelateFlags(parent.uriKey, parent.id);
  const filters = useQuery({
    queryKey: ['filters', field.resource],
    queryFn: () => request<{ filters: IndexFilter[] }>(`${apiPath}/resources/${field.resource}/filters`),
  });
  const data = index.data ?? null;
  // Whether the related Resource searches, from the last reply that loaded, so a refused request leaves the bar as it was.
  const [searchable, setSearchable] = useState(false);
  if (data !== null && data.searchable !== searchable) {
    setSearchable(data.searchable);
  }
  // A search or filter the server refused, such as a term over its length: the panel says why, as the index does.
  const refused = index.error instanceof ApiError && index.error.status === 422 ? index.error.data as { message?: string; errors?: Record<string, string[]> } | null : undefined;
  const refusal = refused === undefined ? null : (Object.values(refused?.errors ?? {})[0]?.[0] ?? refused?.message ?? __('Please fix the highlighted fields.'));
  const rows = data?.rows ?? [];
  const available = filters.data?.filters ?? [];
  const filtered = (state.q ?? '') !== '' || Object.keys(state.filter ?? {}).length > 0;
  const empty = data !== null && rows.length === 0;
  const canCreate = creatingKinds.includes(field.kind) && flags.data?.[field.relationship]?.add === true;
  const pivoted = pivotKinds.includes(field.kind);
  const canAttach = pivoted && flags.data?.[field.relationship]?.attachAny === true;
  // Editing a pivot row is an attach ability on the server, so it shares the attach flag.
  const canEditPivot = pivoted && flags.data?.[field.relationship]?.attach === true;
  const canDetach = pivoted && flags.data?.[field.relationship]?.detach === true;
  const rowActions = canEditPivot || canDetach;
  const createHref = `${basePath}/resources/${field.resource}/new?via=${parent.uriKey}/${String(parent.id)}/${field.relationship}`;
  const ids = rows.map((row) => row.id);
  const tick = useGrid(grid, rows, selection);
  const ticked = ids.filter((id) => selection.selected.has(id)).length;
  const count = field.withCount && data?.count != null ? countText(data.count) : null;
  const total = filtered ? undefined : data?.count?.value;
  // One page that the smallest page size holds has nothing to page through or resize.
  const paged = data !== null && (data.page > 1 || data.hasMore || rows.length > Math.min(...data.perPageOptions));
  const onCount = tab?.onCount;
  // The filter bar reads the tab's state as the index reads its URL; the page URL never holds it.
  const host: BarHost = {
    resource: { uriKey: field.resource, label: field.label, searchable, softDeletes: false },
    filters: { available, applied: {} },
    url: searchParams(state),
    debounce: 0.3,
    shortcut: false,
    visits,
  };

  useEffect(() => {
    if (total !== undefined) {
      onCount?.(total);
    }
  }, [total, onCount]);

  function change(changes: IndexUrlState) {
    // Onto the newest state: the filter bar sends its chips after a debounce, so a sort may come between.
    setState((current) => applyChanges(current, changes));
  }

  function rowUrl(row: RelationRow): string {
    return `${basePath}/resources/${field.resource}/${String(row.related_id)}`;
  }

  // The title cell opens the related record; a click on a control inside it, or in a portal, does its own thing.
  function clickRow(event: MouseEvent<HTMLTableCellElement>, row: RelationRow) {
    if (!(event.target instanceof Element) || !event.currentTarget.contains(event.target) || event.target.closest(ownClick) !== null) {
      return;
    }

    if (event.metaKey || event.ctrlKey) {
      window.open(rowUrl(row), '_blank', 'noopener');
    } else {
      router.visit(rowUrl(row));
    }
  }

  async function detach(row: RelationRow) {
    setDetaching(null);

    try {
      await actions.detach(row.related_id, row.pivot_id);
      toast.success(__(':title was detached.', { title: row.title }));
    } catch (failure) {
      const message = failure instanceof ApiError && failure.status === 403 ? (failure.data as { message?: string } | null)?.message : undefined;
      toast.error(message ?? __(':title could not be detached.', { title: row.title }));
    }
  }

  // A pivot cell saves through the Edit pivot dialog's route, which refetches the rows. The number
  // editor hands over its text; the pivot row takes a number, and an emptied one as null.
  async function savePivot(row: RelationRow, column: FieldSchema, value: unknown): Promise<InlineReply> {
    const sent = column.component === 'number-field' && typeof value === 'string' ? (value === '' ? null : Number(value)) : value;
    await actions.updatePivot(row.related_id, row.pivot_id, { [column.attribute]: sent });

    return { fields: { [column.key]: { value: sent, display: stringValue(sent) } } };
  }

  const create = (
    <Link
      href={createHref}
      className={tab === undefined ? buttonClass() : buttonClass('outline', 'sm')}
    >
      {tab === undefined ? null : <Plus aria-hidden="true" className="size-3.5" />}
      {__('Create')}
    </Link>
  );
  const buttons = (
    <>
      {canCreate && !(empty && !filtered) ? create : null}
      {canAttach ? (
        <Button
          size={tab === undefined ? 'default' : 'sm'}
          onClick={() => {
            setAttaching(true);
          }}
        >
          {__('Attach')}
        </Button>
      ) : null}
    </>
  );
  // Inside a tab the card and the tab row frame the table; the heading stays for screen readers.
  const Frame = tab === undefined ? Card : 'div';

  return (
    <>
      {tab === undefined ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Heading field={field} open bodyId={bodyId} count={count} onToggle={onToggle} />
          {buttons}
        </div>
      ) : (
        <>
          <div className="sr-only">
            <Heading field={{ ...field, collapsible: false }} open bodyId={bodyId} count={count} onToggle={onToggle} />
          </div>
          {tab.actions === null ? null : createPortal(buttons, tab.actions)}
        </>
      )}
      <Frame id={bodyId} className="overflow-hidden">
        {(searchable || available.length > 0 || (data?.pivotActions?.length ?? 0) > 0) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            {(searchable || available.length > 0) && <FilterBar q={state.q} visit={change} host={host} />}
            {(data?.pivotActions?.length ?? 0) > 0 && (
              <Suspense fallback={null}>
                <PivotActionMenu
                  resource={field.resource}
                  via={`${parent.uriKey}/${String(parent.id)}/${field.relationship}`}
                  actions={data?.pivotActions ?? []}
                  ids={[...selection.selected]}
                  queryKey={['relation', parent.uriKey, String(parent.id), field.relationship]}
                />
              </Suspense>
            )}
          </div>
        )}
        {refusal !== null ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <p>{refusal}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setState({});
              }}
            >
              {__('Reset')}
            </Button>
          </div>
        ) : empty ? (
          <EmptyState
            label={field.label}
            filtered={filtered}
            createHref={canCreate && !filtered ? createHref : null}
            // As on the index: the search and filters go, the sort stays.
            onClear={() => {
              change({ q: undefined, filter: undefined });
            }}
          />
        ) : (
          <div className="relative overflow-x-auto" role="region" aria-label={__(':resource table', { resource: field.label })}>
            {/* A grid of one tab stop, as on the Resource's own list. */}
            <table ref={grid} role="grid" aria-rowcount={-1} data-lathe-table className="w-full text-sm [&_tr>*:first-child]:ps-5 [&_tr>*:last-child]:pe-5">
              <thead>
                <tr>
                  <th scope="col" className="w-10 px-3">
                    {/* eslint-disable-next-line lathe/no-raw-ui -- the table's selection boxes stay native, the shipped design of a row's tick */}
                    <input
                      type="checkbox"
                      aria-label={__('Select all')}
                      className="block size-4"
                      checked={ids.length > 0 && ticked === ids.length}
                      ref={(input) => {
                        if (input !== null) {
                          input.indeterminate = ticked > 0 && ticked < ids.length;
                        }
                      }}
                      onChange={() => {
                        selection.toggleAll(ids);
                      }}
                    />
                  </th>
                  {(data?.columns ?? []).map((column) => (
                    <HeaderCell
                      key={column.key}
                      column={column}
                      sortKeys={data?.sortKeys ?? []}
                      sort={state.sort}
                      // The panel sorts by one column at a time, so Shift adds nothing.
                      onSort={() => {
                        change({ sort: nextSort(state.sort, column.sortKey, false) });
                      }}
                    />
                  ))}
                  {rowActions ? (
                    <th scope="col" className="px-3">
                      <span className="sr-only">{__('Actions')}</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, position) => (
                  <tr key={rowKey(rows, position)} data-row="" className={bodyRow}>
                    <td tabIndex={-1} className={cn('w-10 px-3', cursorCell)}>
                      {/* eslint-disable-next-line lathe/no-raw-ui -- the table's selection boxes stay native, the shipped design of a row's tick */}
                      <input
                        type="checkbox"
                        tabIndex={-1}
                        aria-label={__('Select :title', { title: row.title })}
                        className="block size-4"
                        checked={selection.selected.has(row.id)}
                        onChange={(event) => {
                          tick(row.id, (event.nativeEvent as globalThis.MouseEvent).shiftKey);
                        }}
                      />
                    </td>
                    {(data?.columns ?? []).map((column, index) => {
                      const kept = saved[String(row.related_id)];
                      const fresh = kept?.over === row ? kept : undefined;
                      const cell = (fresh?.cells ?? row.cells)[column.key];
                      // A cell edits in place against the related record; a pivot cell against its pivot row, as the Edit pivot dialog does.
                      const inline = column.pivot === true ? canEditPivot && editsInline(column, { abilities: { update: true } }, cell) : editsInline(column, row, cell);
                      const opens = index === 0 && !inline;

                      return (
                        <td
                          key={column.key}
                          tabIndex={position === 0 && index === 0 ? 0 : -1}
                          data-open={opens ? '' : undefined}
                          role={inline ? 'gridcell' : undefined}
                          aria-label={inline && cell !== undefined ? inlineName(column, cell, __) : undefined}
                          onClick={
                            opens
                              ? (event) => {
                                  clickRow(event, row);
                                }
                              : undefined
                          }
                          className={cn('max-w-80 px-3 whitespace-nowrap', !inline && 'truncate', opens && 'cursor-pointer hover:underline', alignClass(column), cursorCell)}
                        >
                          {cell !== undefined &&
                            (inline ? (
                              <InlineCell
                                uriKey={field.resource}
                                rowId={row.related_id}
                                column={column as unknown as FieldSchema}
                                cell={cell}
                                token={cell.updatedAt ?? (fresh === undefined ? row.updatedAt : fresh.updatedAt)}
                                onRow={(cells, updatedAt) => {
                                  // A dotted cell's save leaves the row's own token as it was.
                                  setSaved((current) => ({
                                    ...current,
                                    [String(row.related_id)]: { over: row, cells: { ...row.cells, ...cells }, updatedAt: updatedAt === undefined ? (current[String(row.related_id)]?.updatedAt ?? row.updatedAt) : updatedAt },
                                  }));
                                }}
                                put={column.pivot === true ? (value) => savePivot(row, column as unknown as FieldSchema, value) : undefined}
                              />
                            ) : (
                              <TableCell column={column} cell={cell} />
                            ))}
                        </td>
                      );
                    })}
                    {rowActions ? (
                      <td data-row-menu="" tabIndex={-1} className={cn('px-3 text-end whitespace-nowrap', cursorCell)}>
                        {canEditPivot ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            tabIndex={-1}
                            onClick={() => {
                              setEditing(row);
                            }}
                          >
                            {__('Edit pivot')}
                          </Button>
                        ) : null}
                        {canDetach ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            tabIndex={-1}
                            className="text-destructive"
                            onClick={() => {
                              setDetaching(row);
                            }}
                          >
                            {__('Detach')}
                          </Button>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data !== null && paged && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-3 py-2 text-sm">
            <label htmlFor={perPageId} className="text-muted-foreground">
              {__('Per page')}
            </label>
            <Select
              id={perPageId}
              size="sm"
              value={String(data.perPage)}
              options={data.perPageOptions.map((option) => ({ value: String(option), label: String(option) }))}
              onChange={(option) => {
                change({ per_page: Number(option) });
              }}
            />
            <Pagination
              type="simple"
              page={data.page}
              hasMorePages={data.hasMore}
              loadingMore={false}
              onPage={(page) => {
                change({ page });
              }}
              onLoadMore={() => undefined}
            />
          </div>
        )}
      </Frame>
      {attaching ? (
        <AttachRelationModal
          parent={parent}
          field={field}
          onClose={() => {
            setAttaching(false);
          }}
        />
      ) : null}
      {editing === null ? null : (
        <UpdatePivotModal
          parent={parent}
          field={field}
          row={editing}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
      {detaching === null ? null : (
        <Modal
          labelledBy={detachTitleId}
          onClose={() => {
            setDetaching(null);
          }}
        >
          <ModalHeader>
            <ModalTitle id={detachTitleId}>{__('Detach :title?', { title: detaching.title })}</ModalTitle>
          </ModalHeader>
          <ModalFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDetaching(null);
              }}
            >
              {__('Cancel')}
            </Button>
            <Button
              variant="destructive-solid"
              onClick={() => {
                void detach(detaching);
              }}
            >
              {__('Detach')}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </>
  );
}
