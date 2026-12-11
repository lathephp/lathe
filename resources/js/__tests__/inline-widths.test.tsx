import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearUndo } from '../index/undo';
import { urlOf } from './preview-support';
import { editCell, fakeInertiaServer, indexTable, pick, renderPage, type FakeRequest } from './support';

// The widths the columns had when the Status editor opened hold through the save and the reload
// that takes the row off the Pending tab: the trigger, the saved value and the rows that rise
// would each resize them in a table that sizes its columns from their content.

let requests: FakeRequest[];

beforeEach(() => {
  requests = fakeInertiaServer();
  router.flushAll();
  __panel.toasts.set([]);
  window.history.replaceState(null, '', '/lathe/resources/orders?tab=pending');
});

afterEach(() => {
  clearUndo();
  vi.restoreAllMocks();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

function orders(rows: number) {
  const table = indexTable('orders');
  table.rows.reverse();
  table.rows.splice(rows);

  return { ...table, sortKeys: [] };
}

const page = (rows: number) => ({ table: orders(rows), state: { page: 1, perPage: 25, hasMorePages: false }, count: { value: rows, exact: true, capped: false, estimated: false } });

// jsdom lays nothing out, so each header reports a width of its own.
function headerWidths() {
  vi.spyOn(HTMLTableCellElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLTableCellElement) {
    return { width: 40 + this.cellIndex * 10 } as DOMRect;
  });
}

const headers = () => Array.from(screen.getByRole('grid').querySelectorAll<HTMLTableCellElement>('thead tr:first-child > th'));

describe('column widths through an inline save', () => {
  it('holds the widths from the editor opening through the reload that takes the row off', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
      Promise.resolve(
        init?.method === 'PATCH'
          ? new Response(JSON.stringify({ field: 'status', fields: { status: { value: 'paid', display: 'paid' } }, updatedAt: 't1' }), { status: 200 })
          : new Response(urlOf(input).includes('/preview') ? '{}' : null, { status: 204 }),
      ),
    );
    headerWidths();
    renderPage('Resources/Index', { resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition }, ...page(2) }, { url: '/lathe/resources/orders?tab=pending' });
    const table = screen.getByRole('grid');
    expect(table.style.tableLayout).toBe('');

    await editCell('Status');
    expect(table.style.tableLayout).toBe('fixed');
    expect(headers().map((header) => header.style.width)).toEqual(headers().map((_, index) => `${String(40 + index * 10)}px`));

    await pick('Paid');
    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    await act(async () => {
      requests[0]?.respond(200, { component: 'Resources/Index', url: '/lathe/resources/orders?tab=pending', props: page(1) });
      await Promise.resolve();
    });

    expect(document.querySelectorAll('tbody tr[data-row]')).toHaveLength(1);
    expect(table.style.tableLayout).toBe('fixed');
    expect(headers()[1]?.style.width).toBe('50px');

    // Another page of the list lays its columns out again.
    await act(async () => {
      router.visit('/lathe/resources/orders?tab=pending&page=2', { preserveState: true });
      await Promise.resolve();
    });
    await act(async () => {
      requests[1]?.respond(200, { component: 'Resources/Index', url: '/lathe/resources/orders?tab=pending&page=2', props: { ...page(1), resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition } } });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(table.style.tableLayout).toBe('');
    });
    expect(headers()[1]?.style.width).toBe('');
  });
});
