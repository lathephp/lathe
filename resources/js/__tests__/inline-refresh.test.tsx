import { __panel } from '@lathephp/core';
import { router } from '@inertiajs/react';
import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearUndo } from '../index/undo';
import { editCell, indexTable, pick, renderPage } from './support';

beforeEach(() => {
  __panel.toasts.set([]);
  window.history.replaceState({}, '', '/lathe/resources/orders?tab=pending');
});

afterEach(() => {
  clearUndo();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };
// The workbench's Orders, whose Status is marked refreshesTable, with two pending rows.
function renderOrders(refreshes: boolean) {
  const table = indexTable('orders');
  table.rows.splice(2);
  table.rows.forEach((row) => {
    Object.assign(row.cells, { status: { value: 'pending', display: 'pending' } });
    row.abilities = { ...row.abilities, update: true, inlineEdit: true };
  });
  table.columns.forEach((column) => {
    if (column.key === 'status' && !refreshes) {
      delete (column as { refreshesTable?: boolean }).refreshesTable;
    }
  });

  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table: { ...table, sortKeys: [] },
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: 2, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders?tab=pending' },
  );
}

const saved = (id: number, value: string) =>
  new Response(JSON.stringify({ field: 'status', fields: { status: { value, display: value } }, updatedAt: `t-${String(id)}` }), { status: 200 });

/** The reloads the inline saves asked for; a poll or the page's own deferred visit asks for other props. */
function reloads(reload: { mock: { calls: unknown[][] } }) {
  return reload.mock.calls.filter((call) => ((call[0] as { only?: string[] } | undefined)?.only ?? []).includes('tabCounts'));
}

describe('a field that refreshes the table', () => {
  it('reloads the rows, the counts and the summaries once after a save', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(saved(12, 'paid'));
    const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    renderOrders(true);

    await editCell('Status');
    await pick('Paid');

    await waitFor(() => {
      expect(reloads(reload)).toHaveLength(1);
    });
    expect((reloads(reload)[0]?.[0] as { only: string[] }).only).toEqual(['table', 'state', 'count', 'tabCounts', 'summaries', 'navigationBadges']);
  });

  it('reloads nothing for a field without it', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(saved(12, 'paid'));
    const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    renderOrders(false);

    await editCell('Status');
    await pick('Paid');

    await waitFor(() => {
      expect(__panel.toasts.get()).toHaveLength(1);
    });
    expect(reloads(reload)).toHaveLength(0);
  });

  it('reloads nothing after a save the server refused, and the row keeps its value', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ message: 'Invalid', errors: { status: ['The selected status is invalid.'] } }), { status: 422 }));
    const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    renderOrders(true);

    await editCell('Status');
    await pick('Shipped');

    await screen.findByText('The selected status is invalid.');
    expect(reloads(reload)).toHaveLength(0);
  });

  it('reloads once, after both answer, for saves on two rows close together', async () => {
    const answers: ((response: Response) => void)[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          answers.push(resolve);
        }),
    );
    const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    renderOrders(true);

    for (const row of [0, 1]) {
      await editCell('Status', 'Enter', row);
      await pick('Paid');
    }
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    answers[0]?.(saved(12, 'paid'));
    await waitFor(() => {
      expect(__panel.toasts.get()).toHaveLength(1);
    });
    expect(reloads(reload)).toHaveLength(0);
    answers[1]?.(saved(13, 'paid'));

    await waitFor(() => {
      expect(reloads(reload)).toHaveLength(1);
    });
  });
});
