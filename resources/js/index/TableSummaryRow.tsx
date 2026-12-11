import { useTranslation } from '@lathephp/core';
import { cn } from '../lib/cn';
import { alignClass } from './ResourceTable';
import type { Column, ColumnPin, Summaries, SummaryValue } from './types';

interface TableSummaryRowProps {
  columns: Column[];
  summaries: Summaries;
  /** Each column's sticky class and offset, so the title and the pinned totals stay with their columns. */
  pins: ColumnPin[];
  /** The class of the checkbox column before the fields, which the footer leaves empty. */
  leading: string;
  /** Whether a row menu column follows the fields. */
  trailing: boolean;
}

/** The footer rows "This page" and "All records", each total under its own column. */
export function TableSummaryRow({ columns, summaries, pins, leading, trailing }: TableSummaryRowProps) {
  const { __ } = useTranslation();
  const rowClass = 'h-10 border-t border-border font-medium';

  // A label sits above its total; one that repeats the column's header is left out.
  const totals = (values: SummaryValue[] | undefined, column: Column) =>
    values?.map((summary, index) => (
      <span key={index} className="block">
        {summary.label !== null && summary.label.toLowerCase() !== column.label.toLowerCase() && <span className="block text-xs font-normal text-muted-foreground">{summary.label}</span>}
        {summary.value ?? '—'}
      </span>
    ));

  // Out of the flow and on the column's edge, so a total wider than the rows, which arrives after
  // the first paint, never widens its column: it reaches into the empty cell beside it instead.
  const anchored = (values: SummaryValue[] | undefined, column: Column) =>
    values !== undefined && (
      <span
        data-summary-total=""
        className={cn('absolute inset-y-0 flex flex-col justify-center whitespace-nowrap', alignClass(column) === 'text-end' ? 'end-3 items-end text-end' : 'start-3')}
      >
        {totals(values, column)}
      </span>
    );

  const row = (title: string, values: Record<string, SummaryValue[] | undefined>) => (
    <tr className={rowClass}>
      <td className={leading} />
      {columns.map((column, index) =>
        index === 0 ? (
          <th key={column.key} scope="row" className={cn('px-3 text-start whitespace-nowrap', pins[0]?.className)}>
            {title}
            {totals(values[column.key], column)}
          </th>
        ) : (
          <td key={column.key} className={cn('relative px-3', pins[index]?.className)} style={pins[index]?.style}>
            {anchored(values[column.key], column)}
          </td>
        ),
      )}
      {trailing && <td />}
    </tr>
  );

  return (
    <tfoot className="animate-in fade-in duration-[160ms] motion-reduce:animate-none">
      {summaries.page !== null && row(__('This page'), summaries.page)}
      {summaries.allRecords !== null && row(__('All records'), summaries.allRecords)}
      {summaries.allRecords === null && summaries.message !== null && (
        <tr className={rowClass}>
          <td className={leading} />
          <th scope="row" className={cn('px-3 text-start whitespace-nowrap', pins[0]?.className)}>
            {__('All records')}
          </th>
          <td colSpan={Math.max(columns.length - 1, 1) + (trailing ? 1 : 0)} className="px-3 text-muted-foreground">
            {summaries.message}
          </td>
        </tr>
      )}
    </tfoot>
  );
}
