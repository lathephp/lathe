import { type Translator, useTranslation } from '@lathephp/core';
import { Link, router, usePage } from '@inertiajs/react';
import { Columns3, Eye, Pencil } from 'lucide-react';
import { Fragment, Suspense, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { optionsOf } from '../fields/choice/options';
import { shown } from '../fields/choice/SelectFields';
import type { Cell, FieldSchema } from '../fields/types';
import { cn } from '../lib/cn';
import { instantProps } from '../lib/instant';
import { editInPlace } from '../records/editInPlace';
import { TableCell } from '../table/cells';
import { useGrid, type GridPreview, type GridRowSelection } from '../table/useGrid';
import type { SharedProps } from '../types';
import { GroupHeaderRow } from './GroupHeaderRow';
import { GroupSummaryRow } from './GroupSummaryRow';
import { InlineCell } from './InlineCell';
import { ColumnPicker, TableSummaryRow } from './lazy';
import { hasRowMenu, RowMenu } from './RowMenu';
import { TableSummaryPlaceholder } from './TableSummaryPlaceholder';
import type { Column, ColumnPin, IndexProps, Row } from './types';
import { Badge } from '../components/ui/Badge';
import { Button, buttonClass } from '../components/ui/Button';

// A row's height at each table density; a loading row takes the same.
/** A cell's value as it reads on screen: a select with options says its option's label, as its badge shows it. */
function spoken(column: Column, cell: Cell): string {
  const field = column as unknown as FieldSchema;

  return optionsOf(field).length > 0 ? shown(field, cell.value) : cell.display;
}

/** What a screen reader calls a cell that edits inline, on a list and on a relation table: "Status: Paid. Change status". */
export function inlineName(column: Column, cell: Cell, __: Translator): string {
  return `${column.label}: ${spoken(column, cell)}. ${__('Change :field', { field: column.label.toLowerCase() })}`;
}

/**
 * Whether a cell edits in place, on a list and on a relation table: an inline column, a user who may update
 * the row and edit inline, and a record whose own options offer a value other than the one it holds.
 */
export function editsInline(column: Column, row: { abilities: Record<string, boolean> }, cell: Cell | undefined): boolean {
  const options = cell?.options;
  // A shipped order may only stay shipped, so its Status reads like any read-only cell.
  const fixed = options !== undefined && (options.length === 0 || (!Array.isArray(cell?.value) && options.every((option) => option.value === String(cell?.value))));

  return column.inline === true && cell?.readOnly !== true && (column.inlineRecord === true || (row.abilities.update === true && row.abilities.inlineEdit !== false)) && !fixed;
}

export const rowHeights = { compact: 'h-8', comfortable: 'h-10', spacious: 'h-14' };

// Under 768 px the table scrolls inside its card; the checkbox and the first column stay as the row's anchor.
// A stuck cell sits a layer up, so the cells scrolling beneath it, an inline select included, never paint over it,
// and one more while it holds a refused save's message, so the next row's stuck cell does not cover it.
// It takes its row's colour: the muted header, a hovered or a ticked row.
// On a phone the tick sits at the toolbar's 12 px inset, which leaves the first column the room.
const checkboxColumn = 'sticky start-0 z-[1] w-14 bg-inherit ps-6 pe-4 max-md:w-11 max-md:ps-3';
const firstColumn = 'sticky start-14 max-md:start-11 z-[1] bg-inherit has-[[data-inline-error]]:z-[2]';
// A pinned column stays in view too, at the offset the header cells before it add up to.
const pinnedColumn = 'sticky z-[1] bg-inherit has-[[data-inline-error]]:z-[2]';
// The row menu stays at the end. A sticky cell holds its popover in its own stacking context, so the
// picker's cell sits above the rows, and a row menu's cell rises while its menu is in use.
const menuColumn = 'sticky end-0 bg-inherit';
// Each edge of the pinned blocks draws a hairline and casts a shadow while columns lie beneath it;
// the shadow alone was too faint to see. The hairline is an inset shadow, so it stays with the cell.
const startEdge = 'shadow-[inset_-1px_0_0_var(--border),6px_0_8px_-6px_var(--scrim)] rtl:shadow-[inset_1px_0_0_var(--border),-6px_0_8px_-6px_var(--scrim)]';
const endEdge = 'shadow-[inset_1px_0_0_var(--border),-6px_0_8px_-6px_var(--scrim)] rtl:shadow-[inset_-1px_0_0_var(--border),6px_0_8px_-6px_var(--scrim)]';

// View and Edit sit in the DOM at rest so the cell keeps its width; the row's hover or focus shows them.
const rowLink = `${buttonClass('ghost', 'icon-sm')} opacity-0 group-hover:opacity-100 group-focus-within:opacity-100`;

// The cell cursor: the focused cell, outlined inside its edges.
export const cursorCell = 'focus:outline-2 focus:-outline-offset-2 focus:outline-ring';

/** A body row's classes at a table density, on a list and on a relation table. */
export function rowClass(density: keyof typeof rowHeights, striped: boolean): string {
  return cn('border-b border-border last:border-0', rowHeights[density], striped && 'even:bg-muted/50');
}

interface HeaderCellProps {
  column: Column;
  /** The sort keys the server accepts; a sortable column outside them draws a plain label. */
  sortKeys: string[];
  /** The current sort, `-total_cents,placed_at`. */
  sort: string | undefined;
  /** A header click, with whether Shift was held to add the column to the sort. */
  onSort: (append: boolean) => void;
  className?: string;
  style?: CSSProperties;
}

/** A column's header cell, on a list and on a relation table: its label, or a sort button with both arrows. */
export function HeaderCell({ column, sortKeys, sort, onSort, className, style }: HeaderCellProps) {
  const sortable = column.sortable && sortKeys.includes(column.sortKey);
  const sorted = sortable ? direction(sort, column.sortKey) : 'none';

  return (
    <th scope="col" aria-sort={sortable ? sorted : undefined} style={style} className={cn('px-3 whitespace-nowrap', alignClass(column), className)}>
      {sortable ? (
        <Button
          variant="ghost"
          size="xs"
          className="lathe-sort h-auto"
          onClick={(event) => {
            onSort(event.shiftKey);
          }}
        >
          {column.label}
          {/* Both arrows always; the one of the current direction is drawn in the text colour. */}
          <svg aria-hidden="true" width="8" height="14" viewBox="0 0 8 14">
            <path d="M4 1 7.5 5.5h-7z" />
            <path d="M4 13 .5 8.5h7z" />
          </svg>
        </Button>
      ) : (
        column.label
      )}
    </th>
  );
}

interface ResourceTableProps extends Pick<IndexProps, 'resource' | 'table' | 'state'> {
  loading: boolean;
  /** Only the calls the table makes, so a plugin can hand in its own selection. */
  selection: GridRowSelection;
  /** The ?sort= of the URL, `-total_cents,placed_at`. */
  sort: string | undefined;
  onSort: (sort: string) => void;
  /** Whether the page draws the rows as cards below 768 px, so the table hides there. */
  cards?: boolean;
  /** The preview panel: Space opens it on the cursor's row, and it follows the cursor. */
  preview?: GridPreview;
}

/**
 * A click cycles one column through ascending, descending and off. A plain click makes it the
 * only sort; with append the other columns stay and a new one goes last.
 */
/**
 * A column's fixed width in pixels, from the field's `indexWidth()`; none lets the table size it.
 * The table lays out automatically, so each cell holds it as its least and most, and the header as its least.
 */
export function columnWidth(column: object): { width: string; minWidth: string; maxWidth: string } | undefined {
  const width = 'indexWidth' in column ? column.indexWidth : undefined;
  const px = `${String(width)}px`;

  return typeof width === 'number' ? { width: px, minWidth: px, maxWidth: px } : undefined;
}

/**
 * Whether a row is the one an inline save went over. A client visit, such as the preview panel
 * putting its record in the URL, can hand the page a copy of its rows; a reload's changed row differs.
 */
export function sameRow(saved: Row, row: Row): boolean {
  return saved === row || JSON.stringify(saved) === JSON.stringify(row);
}

/** The text alignment of a column; the index sends each column as the field's full payload, `textAlign` included. */
export function alignClass(column: object): string {
  const align = 'textAlign' in column ? column.textAlign : undefined;

  return align === 'right' ? 'text-end' : align === 'center' ? 'text-center' : 'text-start';
}

export function nextSort(sort: string | undefined, key: string, append: boolean): string {
  const tokens = (sort ?? '').split(',').filter((token) => token !== '');
  const index = tokens.findIndex((token) => token.replace(/^-/, '') === key);
  const current = tokens[index];
  const next = current === undefined ? key : current === key ? `-${key}` : null;

  if (!append) {
    return next ?? '';
  }

  if (index === -1) {
    return [...tokens, key].join(',');
  }

  return tokens.flatMap((token, position) => (position !== index ? [token] : next === null ? [] : [next])).join(',');
}

export function direction(sort: string | undefined, key: string): 'ascending' | 'descending' | 'none' {
  const tokens = (sort ?? '').split(',');

  return tokens.includes(key) ? 'ascending' : tokens.includes(`-${key}`) ? 'descending' : 'none';
}

export function ResourceTable({ resource, table, state, loading, selection, sort, onSort, cards, preview }: ResourceTableProps) {
  const { __ } = useTranslation();
  const { props: { basePath, tableStyle }, onceProps, url: pageUrl } = usePage<SharedProps>();
  // Every row of the trashed-only view is deleted, so its rows carry no Soft Deleted badge.
  const trashedOnly = new URLSearchParams(pageUrl.split('?')[1]).get('trashed') === 'only';
  const { clickAction, showColumnBorders } = resource.definition;
  // Deferred with the count, so the footer arrives after the rows.
  const { summaries, groups, lens } = usePage<Pick<IndexProps, 'summaries' | 'groups' | 'lens'>>().props;
  // The keys of the groups folded shut.
  const [collapsed, setCollapsed] = useState<string[]>([]);
  // TableStyle tight forces the compact height whatever the panel density.
  const density = resource.definition.tableStyle === 'tight' ? 'compact' : tableStyle.density;
  const bodyRow = rowClass(density, tableStyle.striped);
  // A tinted row drops the stripe, a utility that would cover its tint on an even row.
  const tintedRow = rowClass(density, false);
  const border = showColumnBorders && 'border-e border-border last:border-e-0';
  // A lens has no picker, nor the error page, which sends no allColumns.
  const picker = (table.allColumns ?? []).length > 0;
  const withMenu = picker || table.rows.some((row) => hasRowMenu(row, table.rowMenuActions) || row.abilities.view === true || row.abilities.update === true);
  // The title column first, then the pinned ones, then the rest, as the server ordered each.
  const [title, ...rest] = table.columns;
  const pinned = rest.filter((column) => column.pinned === true);
  const columns = title === undefined ? [] : [title, ...pinned, ...rest.filter((column) => column.pinned !== true)];
  const stuck = columns.length === 0 ? 0 : pinned.length + 1;
  // The title attribute's column links the record; the first column does while that one is not shown or
  // edits inline, since a cell that edits in place is no link.
  const linked = columns.some((column) => column.key === table.titleColumn && column.inline !== true) ? table.titleColumn : title?.key;
  const header = useRef<HTMLTableRowElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLTableElement>(null);
  // Each column's width as the rows last laid it out, which the loading rows keep.
  const widths = useRef<number[]>([]);

  // The loading rows hold no text, so without the widths a sort or a page relays the columns.
  useLayoutEffect(() => {
    if (!loading) {
      widths.current = Array.from(header.current?.cells ?? [], (cell) => cell.getBoundingClientRect().width);

      return;
    }

    const cells = grid.current?.querySelector<HTMLTableRowElement>('tbody tr[data-skeleton]')?.cells ?? [];
    Array.from(cells).forEach((cell, index) => {
      const width = widths.current[index];

      if (width !== undefined && width > 0) {
        cell.style.minWidth = `${String(width)}px`;
      }
    });
  }, [loading, table]);
  // The data rows in the order the grid counts them: a folded group's rows are not drawn.
  const shown = table.rows.filter((row) => row.group === undefined || !collapsed.includes(row.group.key));
  const tick = useGrid(grid, shown, selection, preview);
  // The cursor's cell when the page was left, kept in its history entry, so Back puts the cursor there again.
  const [cursor] = useState(() => router.restore<{ id: string; cell: number }>('cursor'));
  const restored = cursor !== undefined && shown.some((row) => String(row.id) === cursor.id);

  // A row's cell holds the tab stop when it is the restored cursor, or else the first row's title cell.
  function stop(row: Row, cell: number) {
    return (restored ? String(row.id) === cursor.id && cell === cursor.cell : shown[0] === row && cell === 1) ? 0 : -1;
  }

  useLayoutEffect(() => {
    if (cursor !== undefined) {
      grid.current?.querySelector<HTMLElement>('tbody td[tabindex="0"]')?.focus({ preventScroll: true });
      // Read once: a later remount, such as rows coming back after an empty filter, keeps the focus where it is.
      router.remember(undefined, 'cursor');
    }

    // Only a visit that leaves the list: a poll, a filter or a hover's prefetch keeps its page.
    return router.on('before', ({ detail: { visit } }) => {
      const cell = grid.current?.querySelector<HTMLTableCellElement>('tbody td[tabindex="0"]');

      if (cell != null && !visit.prefetch && visit.url.pathname !== window.location.pathname) {
        router.remember({ id: cell.parentElement?.dataset.row, cell: cell.cellIndex }, 'cursor');
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);
  // Where each stuck column starts, measured from the header cells.
  const [offsets, setOffsets] = useState<number[]>([]);
  // Whether columns sit scrolled beneath the start block, and beyond the row menu at the end.
  const [edges, setEdges] = useState({ start: false, end: false });

  function measureEdges() {
    const box = scroller.current;

    if (box !== null) {
      const scrolled = Math.abs(box.scrollLeft);
      const start = scrolled > 0;
      const end = box.scrollWidth - box.clientWidth - scrolled > 1;
      setEdges((current) => (current.start === start && current.end === end ? current : { start, end }));
    }
  }

  useLayoutEffect(() => {
    const row = header.current;
    const box = scroller.current;

    if (row === null || box === null) {
      return;
    }

    const cells = Array.from(row.cells).slice(0, stuck + 1);
    const measure = () => {
      let start = 0;
      const next = cells.map((cell) => {
        const at = start;
        start += cell.offsetWidth;

        return at;
      });
      next.shift();
      setOffsets((current) => (current.join() === next.join() ? current : next));
      measureEdges();
    };

    measure();

    // jsdom has no ResizeObserver.
    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(box);
    cells.forEach((cell) => {
      observer.observe(cell);
    });

    return () => {
      observer.disconnect();
    };
  }, [stuck, table.columns]);

  // The sticky class and offset of each column, by its place in `columns`.
  const pins: ColumnPin[] = columns.map((_, index) => {
    const edge = index === stuck - 1 && edges.start && startEdge;

    if (index === 0) {
      return { className: cn(firstColumn, edge) };
    }

    return index < stuck ? { className: cn(pinnedColumn, edge), style: { insetInlineStart: offsets[index] } } : { className: '' };
  });
  const menuClass = cn(menuColumn, edges.end && endEdge);
  // Cells and tokens an inline save sent back, by row, over the row the page had loaded; a reload's newer row wins.
  const [saved, setSaved] = useState<Record<string, { over: Row; cells: Row['cells']; updatedAt: string | null | undefined; tone?: Row['tone'] }>>({});
  // Each column's cell classes, worked out once per render rather than once per cell.
  const cellClasses = columns.map((column, index) => {
    // The sticky title column takes at most 40% of a narrow table, so it never covers the columns that scroll beside it.
    // On a phone the first column, the row's name, wraps rather than cuts, so it reads whole and the columns beside it fit.
    const base = cn(
      'px-3 whitespace-nowrap',
      index === 0 ? 'max-w-[min(20rem,40cqi)] max-md:wrap-anywhere max-md:whitespace-normal max-md:[&_.truncate]:whitespace-normal' : 'max-w-80',
      alignClass(column),
      // From the first inline edit the columns keep their widths, so a date column holds a date's
      // width (and the inline chevron) even while its cells are empty, or a first pick is cut.
      column.component === 'date-field' && 'min-w-[calc(12ch+2.75rem)]',
      pins[index]?.className,
      border,
      cursorCell,
    );

    return { plain: cn(base, 'truncate'), inline: base, style: { ...columnWidth(column), ...pins[index]?.style } };
  });
  const ids = table.rows.map((row) => row.id);
  const ticked = ids.filter((id) => selection.isSelected(id)).length;

  // Edit falls back to detail for a user who may not update the row.
  function rowUrl(row: Row): string | null {
    const detail = `${basePath}/resources/${resource.uriKey}/${String(row.id)}`;

    // A table a plugin draws without the preview panel opens the record's page instead.
    if (clickAction === 'detail' || (clickAction === 'preview' && preview === undefined)) {
      return detail;
    }

    return clickAction === 'edit' ? (row.abilities.update === true ? `${detail}/edit` : detail) : null;
  }

  // A record page opens at once with the row's title; an edit form has no skeleton, so it waits.
  function visitOptions(row: Row) {
    return clickAction === 'detail' ? { component: 'Resources/Detail', pageProps: instantProps({ title: row.title }, onceProps) } : {};
  }

  // Resting on a row's first cell for 75 ms fetches its page, kept 30 s or until a write to the resource.
  const hover = useRef<number | undefined>(undefined);

  function prefetchRow(row: Row) {
    const url = rowUrl(row);

    if (url !== null) {
      hover.current = window.setTimeout(() => {
        router.prefetch(url, visitOptions(row), { cacheFor: '30s', cacheTags: `resource:${resource.uriKey}` });
      }, 75);
    }
  }

  // The title cell runs the click action; Enter on a cell that cannot be edited presses it.
  function openRow(event: MouseEvent, row: Row) {
    const url = rowUrl(row);
    event.preventDefault();

    if (clickAction === 'select') {
      selection.toggle(row.id);
    } else if (clickAction === 'preview' && preview !== undefined) {
      preview.show(row.id);
    } else if (url !== null && (event.metaKey || event.ctrlKey)) {
      window.open(url, '_blank', 'noopener');
    } else if (url !== null && !(clickAction === 'edit' && row.abilities.update === true && editInPlace(resource.uriKey, row.id, row.title))) {
      router.visit(url, visitOptions(row));
    }
  }

  const placeholder = (
    <TableSummaryPlaceholder
      columns={columns}
      // A paged table totals the page and all records, an unpaged one only the records.
      rows={state.hasMorePages || state.page > 1 ? 2 : 1}
      leading={cn(checkboxColumn, border)}
      trailing={withMenu}
    />
  );

  return (
    // Relative, so the visually hidden header labels stay inside the scroll box on a narrow screen.
    <div
      ref={scroller}
      // Below 768 px the page shows the rows as cards instead.
      // A container, so the sticky title column can take a share of the table's own width.
      className={cn('relative @container overflow-x-auto', cards === true && 'max-md:hidden')}
      role="region"
      aria-label={__(':resource table', { resource: resource.label })}
      onScroll={measureEdges}
    >
      {/* A grid of one tab stop: the cursor's cell; the controls in the rows wait for it. */}
      <table ref={grid} role="grid" aria-rowcount={-1} data-lathe-table className="w-full text-sm">
        <thead>
          <tr ref={header}>
            <th scope="col" className={cn(checkboxColumn, border)}>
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
                  // An All page holds every matching row and may pass the ids a selection may name,
                  // so ticking it whole selects them all matching, which the server reads as the query.
                  if (state.perPage === 'all' && resource.definition.selectAllMatching !== false && selection.selectAllMatching !== undefined && ticked < ids.length) {
                    selection.selectAllMatching();
                  } else {
                    selection.toggleAll(ids);
                  }
                }}
              />
            </th>
            {columns.map((column, index) => (
              <HeaderCell
                key={column.key}
                column={column}
                sortKeys={table.sortKeys}
                sort={sort}
                onSort={(append) => {
                  onSort(nextSort(sort, column.sortKey, append));
                }}
                // No most on the header: a label wider than the column widens it, so it never runs into the next one.
                style={{ ...columnWidth(column), maxWidth: undefined, ...pins[index]?.style }}
                className={cn(pins[index]?.className, border)}
              />
            ))}
            {withMenu && (
              <th scope="col" className={cn('z-20 w-12 px-3', menuClass, border)}>
                <span className="sr-only">{__('Actions')}</span>
                {picker && <ColumnsButton uriKey={resource.uriKey} table={table} />}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: state.perPage === 'all' ? table.rows.length : state.perPage }, (_, index) => (
                <tr key={index} data-skeleton="" aria-hidden="true" className={bodyRow}>
                  <td className={cn(checkboxColumn, border)}>
                    {/* eslint-disable-next-line lathe/no-raw-ui -- the table's selection boxes stay native, the shipped design of a row's tick */}
                    <input type="checkbox" disabled tabIndex={-1} className="block size-4" />
                  </td>
                  {columns.map((column) => (
                    <td key={column.key} className={cn('px-3', border)}>
                      <span data-slot="skeleton" className="cn-skeleton block h-3" />
                    </td>
                  ))}
                  {withMenu && <td className={cn(border)} />}
                </tr>
              ))
            : table.rows.map((row, position) => {
                const group = row.group;
                const kept = saved[String(row.id)];
                const fresh = kept !== undefined && sameRow(kept.over, row) ? kept : undefined;
                // One of the five tones each style draws, never free text; a save may change it.
                const tone = fresh === undefined ? row.tone : fresh.tone;
                const next = table.rows[position + 1];
                const folded = group !== undefined && collapsed.includes(group.key);
                // The last group may go on past the page bottom, so its subtotal would not match the rows shown.
                const subtotal =
                  group !== undefined && !folded && next?.group?.key !== group.key && (next !== undefined || !state.hasMorePages)
                    ? summaries?.groups?.[group.key]
                    : undefined;

                return (
                  <Fragment key={row.id}>
                    {group !== undefined && table.rows[position - 1]?.group?.key !== group.key && (
                      <GroupHeaderRow
                        group={group}
                        colSpan={columns.length + 1 + (withMenu ? 1 : 0)}
                        collapsible={groups?.active?.collapsible ?? false}
                        expanded={!folded}
                        onToggle={() => {
                          setCollapsed(folded ? collapsed.filter((key) => key !== group.key) : [...collapsed, group.key]);
                        }}
                      />
                    )}
                    {!folded && (
                      <tr data-row={row.id} className={cn('group', tone === undefined || tone === 'muted' ? bodyRow : tintedRow, tone && `cn-row-tone-${tone}`)}>
                        <td tabIndex={stop(row, 0)} className={cn(checkboxColumn, border, cursorCell)}>
                          {/* eslint-disable-next-line lathe/no-raw-ui -- the table's selection boxes stay native, the shipped design of a row's tick */}
                          <input
                            type="checkbox"
                            tabIndex={-1}
                            aria-label={__('Select :title', { title: row.title })}
                            className="block size-4"
                            checked={selection.isSelected(row.id)}
                            onChange={(event) => {
                              tick(row.id, (event.nativeEvent as globalThis.MouseEvent).shiftKey);
                            }}
                          />
                        </td>
                        {columns.map((column, index) => {
                          const cell = (fresh?.cells ?? row.cells)[column.key];
                          const inline = editsInline(column, row, cell);
                          const url = column.key === linked && !inline && clickAction !== 'ignore' ? rowUrl(row) : undefined;

                          return (
                            <td
                              key={column.key}
                              tabIndex={stop(row, index + 1)}
                              // The name tells a screen reader the cell edits: "Status: Draft. Change status".
                              role={inline ? 'gridcell' : undefined}
                              aria-label={inline && cell !== undefined ? inlineName(column, cell, __) : undefined}
                              // A tone and a weight paint through app.css's cell rules.
                              data-lathe-cell-tone={cell?.tone}
                              data-lathe-cell-bold={cell?.bold === true ? '' : undefined}
                              // The title cell is the row's link: a click on it, not on a control inside, runs the click action.
                              data-open={url === undefined ? undefined : ''}
                              onClick={
                                url === undefined
                                  ? undefined
                                  : (event) => {
                                      // A click inside a portal, such as a preview, reaches the cell through React's tree only.
                                      if (event.target instanceof Element && event.currentTarget.contains(event.target) && event.target.closest('a, button, input, label, select') === null) {
                                        openRow(event, row);
                                      }
                                    }
                              }
                              className={cn(inline ? cellClasses[index]?.inline : cellClasses[index]?.plain, url !== undefined && 'cursor-pointer hover:underline')}
                              style={cellClasses[index]?.style}
                              onMouseEnter={
                                column.key === linked
                                  ? () => {
                                      prefetchRow(row);
                                    }
                                  : undefined
                              }
                              onMouseLeave={
                                column.key === linked
                                  ? () => {
                                      window.clearTimeout(hover.current);
                                    }
                                  : undefined
                              }
                            >
                              {cell !== undefined &&
                                (inline ? (
                                  <InlineCell
                                    uriKey={column.inlineRecord === true && lens != null ? `${resource.uriKey}/lenses/${lens.uriKey}` : resource.uriKey}
                                    rowId={row.id}
                                    column={column as unknown as FieldSchema}
                                    cell={cell}
                                    token={cell.updatedAt ?? (fresh === undefined ? row.updatedAt : fresh.updatedAt)}
                                    onRow={(cells, updatedAt, tone) => {
                                      // A save answers with the Resource's cells; a lens computes its own, so it takes the edited one only,
                                      // over the cells it shows now, so an earlier edit of the row stays.
                                      const taken = lens == null ? cells : { [column.key]: cells[column.key] ?? cell };
                                      const shown = (current: typeof saved) => {
                                        const before = current[String(row.id)];

                                        return before !== undefined && sameRow(before.over, row) ? before.cells : row.cells;
                                      };
                                      setSaved((current) => ({ ...current, [String(row.id)]: { over: row, cells: { ...shown(current), ...taken }, updatedAt: updatedAt === undefined ? (current[String(row.id)]?.updatedAt ?? row.updatedAt) : updatedAt, tone } }));
                                      preview?.saved?.({ ...row, cells: { ...shown(saved), ...taken } });
                                    }}
                                  />
                                ) : (
                                  <TableCell column={column} cell={cell} />
                                ))}
                              {index === 0 && row.trashed === true && !trashedOnly && (
                                <Badge variant="secondary" className="ms-2">
                                  {__('Soft Deleted')}
                                </Badge>
                              )}
                            </td>
                          );
                        })}
                        {withMenu && (
                          <td data-row-menu="" tabIndex={stop(row, columns.length + 1)} className={cn('z-[1] px-3 hover:z-10 focus-within:z-10', menuClass, border, cursorCell)}>
                            <div className="flex items-center justify-end gap-0.5">
                              {row.abilities.view === true && (
                                <Link
                                  href={`${basePath}/resources/${resource.uriKey}/${String(row.id)}`}
                                  aria-label={__('View :title', { title: row.title })}
                                  tabIndex={-1}
                                  className={rowLink}
                                >
                                  <Eye aria-hidden="true" className="size-4" />
                                </Link>
                              )}
                              {row.abilities.update === true && (
                                <Link
                                  href={`${basePath}/resources/${resource.uriKey}/${String(row.id)}/edit`}
                                  aria-label={__('Edit :title', { title: row.title })}
                                  tabIndex={-1}
                                  onClick={(event) => {
                                    editInPlace(resource.uriKey, row.id, row.title, event);
                                  }}
                                  className={rowLink}
                                >
                                  <Pencil aria-hidden="true" className="size-4" />
                                </Link>
                              )}
                              {hasRowMenu(row, table.rowMenuActions) && <RowMenu uriKey={resource.uriKey} row={row} actionsPath={lens == null ? undefined : `resources/${resource.uriKey}/lenses/${lens.uriKey}`} />}
                            </div>
                          </td>
                        )}
                      </tr>
                    )}
                    {subtotal !== undefined && (
                      <GroupSummaryRow
                        columns={columns}
                        values={subtotal}
                        pins={pins}
                        leading={cn(checkboxColumn, border)}
                        trailing={withMenu}
                      />
                    )}
                  </Fragment>
                );
              })}
        </tbody>
        {!loading && summaries === undefined && resource.hasSummaries === true && placeholder}
        {!loading && summaries !== undefined && summaries !== null && (
          // The totals' code loads with their deferred values; until it lands the placeholder holds their place.
          <Suspense fallback={placeholder}>
            <TableSummaryRow
              columns={columns}
              summaries={summaries}
              pins={pins}
              leading={cn(checkboxColumn, border)}
              trailing={withMenu}
            />
          </Suspense>
        )}
      </table>
    </div>
  );
}

/** The Columns button at the header's end; the picker's code loads on the first press, and pointing at the button starts it early. */
function ColumnsButton({ uriKey, table }: { uriKey: string; table: IndexProps['table'] }) {
  const { __ } = useTranslation();
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);

  return (
    <div className="relative flex justify-end">
      <Button
        ref={setTrigger}
        variant="ghost"
        size="icon-sm"
        aria-label={__('Columns')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={() => {
          void ColumnPicker.preload();
        }}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Columns3 aria-hidden="true" className="size-4" />
      </Button>
      {open && (
        <Suspense fallback={null}>
          <ColumnPicker
            uriKey={uriKey}
            columns={table.allColumns ?? []}
            choice={table.columnChoice ?? null}
            trigger={trigger}
            onClose={() => {
              setOpen(false);
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
