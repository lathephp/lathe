import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearUndo } from '../index/undo';
import { cellOf, editCell, indexTable, pick, renderPage } from './support';

afterEach(() => {
  clearUndo();
  vi.restoreAllMocks();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

// The workbench's Orders as the server sends them: a shipped order first, then a pending one.
function renderOrders() {
  const table = indexTable('orders');
  table.columns.forEach((column) => {
    // A save here reads the cells it sends back; a reload would ask a server there is none of.
    if ('refreshesTable' in column) {
      delete column.refreshesTable;
    }
  });

  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table: { ...table, sortKeys: [] },
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: table.rows.length, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders' },
  );
}

const optionNames = async () => (await screen.findAllByRole('option')).map((option) => option.textContent);

describe("a select cell offers its own record's options", () => {
  it('lists Pending, Paid and Cancelled for a pending order', async () => {
    renderOrders();

    await editCell('Status', 'Enter', 1);
    expect(await optionNames()).toEqual(['Pending', 'Paid', 'Cancelled']);
  });

  it("draws a shipped order's Status as read-only, since its options hold only Shipped", async () => {
    renderOrders();

    await editCell('Status', 'Enter', 0);

    expect(cellOf('Status', 0).getAttribute('aria-label')).toBeNull();
    expect(cellOf('Status', 0).querySelector('[data-inline-cell]')).toBeNull();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(cellOf('Status', 1).getAttribute('aria-label')).toBe('Status: Pending. Change status');
  });

  it('offers the options the save sent back once the order is paid', async () => {
    const paid = [
      { value: 'paid', label: 'Paid' },
      { value: 'shipped', label: 'Shipped' },
      { value: 'cancelled', label: 'Cancelled' },
    ];
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ field: 'status', fields: { status: { value: 'paid', display: 'paid', options: paid } }, updatedAt: 't1' }), { status: 200 }));
    renderOrders();

    await editCell('Status', 'Enter', 1);
    await pick('Paid');
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    await editCell('Status', 'Enter', 1);
    expect(await optionNames()).toEqual(['Paid', 'Shipped', 'Cancelled']);
  });
});
