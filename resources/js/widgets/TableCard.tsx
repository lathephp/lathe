import { formatNumber, useTranslation } from '@lathephp/core';
import { createElement } from 'react';
import { Button } from '../components/ui/Button';
import { cn } from '../lib/cn';
import { formatMetric } from './number';
import { tableIcon } from './tableIcons';
import type { TableSort, WidgetRendererProps } from './types';

interface TableColumn {
  key: string;
  label: string;
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
  summary?: 'sum';
  prefix?: string;
  suffix?: string;
  format?: string;
}

/** TableWidget::calculate(). */
export interface TablePayload {
  columns: TableColumn[];
  rows: Record<string, unknown>[];
  emptyText: string;
  /** The total of each summary column over the rows sent, only when a column has one. */
  summary?: Record<string, number>;
}

/** A MetricTableRow, as jsonSerialize() sends it. */
interface MetricRow {
  title?: string;
  subtitle?: string;
  icon?: string;
  iconClass?: string;
  actions?: { label: string; url?: string }[];
}

// Literal class names, so Tailwind finds them.
const aligns = { left: 'text-start', center: 'text-center', right: 'text-end tabular-nums' };

const isMetricRow = (row: Record<string, unknown>): row is Record<string, unknown> & MetricRow => 'title' in row || 'icon' in row || 'actions' in row;

/** A number of a column that sets a prefix, suffix or format, written as a value card writes it, every digit kept. */
function metric(value: number, column: TableColumn): string {
  return formatMetric(value, { prefix: column.prefix ?? null, suffix: column.suffix ?? null, suffixInflection: true, format: column.format ?? null }, true);
}

function cell(value: unknown, column: TableColumn): string {
  if (value === null || value === undefined) {
    return '—';
  }

  if (typeof value === 'number') {
    return column.prefix === undefined && column.suffix === undefined && column.format === undefined ? formatNumber(value) : metric(value, column);
  }

  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The sort a click on this column asks for: descending first, then each click flips it. */
function nextSort(key: string, sort: TableSort | null | undefined): TableSort {
  return { key, direction: sort?.key === key && sort.direction === 'desc' ? 'asc' : 'desc' };
}

/** Rows of tabular data: plain cells per column, or a row with an icon, a title, a subtitle and links. */
export function TableCard({ value, sort, onSort }: WidgetRendererProps) {
  const { __ } = useTranslation();
  const result = value as TablePayload | null;

  if (result === null || result.rows.length === 0) {
    return <p className="px-3 py-6 text-center text-sm text-muted-foreground md:px-5">{result?.emptyText}</p>;
  }

  return (
    // The card leaves the table its edges; the first and last cells pad it to the card's 20 px.
    <table className="w-full text-sm [&_td:first-child]:ps-3 [&_td:last-child]:pe-3 md:[&_td:first-child]:ps-5 md:[&_td:last-child]:pe-5 [&_th:first-child]:ps-3 [&_th:last-child]:pe-3 md:[&_th:first-child]:ps-5 md:[&_th:last-child]:pe-5">
      {result.columns.length > 0 && (
        <thead>
          <tr className="bg-muted">
            {result.columns.map((column) => {
              const sortable = column.sortable === true && onSort !== undefined;
              const direction = sort?.key === column.key ? sort.direction : null;

              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={sortable ? (direction === null ? 'none' : direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={cn('h-8 px-2 text-[11px] font-semibold tracking-[0.04em] text-muted-foreground uppercase', aligns[column.align ?? 'left'])}
                >
                  {sortable ? (
                    // The list's sort button: app.css fills the arrow of the th's aria-sort in the text colour.
                    <Button
                      variant="ghost"
                      size="xs"
                      className="lathe-sort h-auto font-semibold"
                      onClick={() => {
                        onSort(nextSort(column.key, sort));
                      }}
                    >
                      {column.label}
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
            })}
          </tr>
        </thead>
      )}
      <tbody>
        {result.rows.map((row, index) =>
          isMetricRow(row) ? (
            <tr key={index} className="border-t border-border first:border-t-0">
              <td colSpan={result.columns.length || undefined} className="px-2 py-2">
                <div className="flex items-center gap-3">
                  {row.icon !== undefined && (
                    <span className={cn('shrink-0 text-muted-foreground', row.iconClass)}>
                      {createElement(tableIcon(row.icon), { 'aria-hidden': true, className: 'size-4' })}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {row.title !== undefined && <div className="truncate font-medium">{row.title}</div>}
                    {row.subtitle !== undefined && <div className="truncate text-xs text-muted-foreground">{row.subtitle}</div>}
                  </div>
                  {row.actions !== undefined && row.actions.length > 0 && (
                    <div className="flex shrink-0 items-center gap-2">
                      {row.actions.map((action, link) =>
                        action.url === undefined ? (
                          <span key={link} className="text-xs text-muted-foreground">
                            {action.label}
                          </span>
                        ) : (
                          <a key={link} href={action.url} className="text-xs text-primary hover:underline">
                            {action.label}
                          </a>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </td>
            </tr>
          ) : (
            <tr key={index} className="h-10 border-t border-border">
              {result.columns.map((column, at) => (
                <td key={column.key} className={cn('px-2 tabular-nums', at === 0 ? 'max-w-0 truncate font-medium' : 'w-px ps-10 whitespace-nowrap', aligns[column.align ?? 'left'])}>
                  {cell(row[column.key], column)}
                </td>
              ))}
            </tr>
          ),
        )}
      </tbody>
      {result.summary !== undefined && result.columns.length > 0 && (
        <tfoot>
          <tr className="h-10 border-t border-border font-medium">
            {result.columns.map((column, at) => {
              const total = result.summary?.[column.key];

              return (
                <td key={column.key} className={cn('px-2 tabular-nums', at === 0 ? 'max-w-0 truncate' : 'w-px ps-10 whitespace-nowrap', aligns[column.align ?? 'left'])}>
                  {at === 0 ? __('Total') : total === undefined ? '' : cell(total, column)}
                </td>
              );
            })}
          </tr>
        </tfoot>
      )}
    </table>
  );
}
