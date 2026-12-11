import { Suspense } from 'react';
import { IndexField } from '../fields/registry';
import type { Cell, FieldSchema } from '../fields/types';
import { lazyNamed } from '../lib/lazy';

export type { Cell } from '../fields/types';

// A row needs no tooltip to draw, so it loads with the first cell that has one.
const CellTip = lazyNamed(() => import('./CellTip').then((module) => module.CellTip));

/**
 * Render a cell through the index registry, with the column's whole schema. A wrapping
 * column wraps onto at most 5 lines; any other shows one line with an ellipsis.
 * An unknown key renders the display string.
 */
export function TableCell({ column, cell: sent, whole = false }: { column: { component: string; wrapping?: boolean }; cell: Cell; whole?: boolean }) {
  // The index sends each column as the field's full payload, so the cast only adds what the type left out.
  const field = column as FieldSchema;
  const wrapping = column.wrapping === true;
  // The server sends a limit only with a text past it: cut by characters, as the server counts
  // them, and tipped whole. A phone card draws it whole, since it has the room and no tooltip.
  const cell = whole || sent.limit === undefined ? sent : { ...sent, display: `${Array.from(sent.display).slice(0, sent.limit).join('')}…`, tooltip: sent.tooltip ?? sent.display };
  const tip = cell.tooltip !== undefined && !whole && (
    <Suspense fallback={null}>
      <CellTip text={cell.tooltip} />
    </Suspense>
  );

  // One line needs no element of its own: the cell's td truncates, and a page of 100 rows of
  // 20 columns would mount 2,000 more elements on every render (budget B5).
  if (!wrapping) {
    return (
      <>
        <IndexField field={field} cell={cell} />
        {tip}
      </>
    );
  }

  return (
    <div data-wrapping="true" className="line-clamp-5 whitespace-normal">
      <IndexField field={field} cell={cell} />
      {tip}
    </div>
  );
}
