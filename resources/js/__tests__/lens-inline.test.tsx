import { fireEvent, screen, waitFor } from '@testing-library/react';
import { firstCell, panel, press, urlOf } from './preview-support';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cellOf, editCell, indexTable, pick, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

// The workbench's Pending Orders lens has one inline column, Status; here its Number edits in place too.
function renderLens() {
  const table = Object.assign(indexTable('orders'), { phoneCard: { title: 'number', badge: 'status', meta: null, value: null } });
  table.rows.splice(1);
  // The saves are the point here: the shipped order offers every status, not only its own.
  table.rows.forEach((row) => {
    delete (row.cells as Record<string, { options?: unknown }>).status?.options;
  });
  table.columns.forEach((column) => {
    if (column.key === 'number') {
      Object.assign(column, { inline: true });
    }
    if ('meter' in column) {
      column.meter = null;
    }
    // These tests read the cells a save sends back; a reload of the lens would ask a server there is none of.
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
      lens: { uriKey: 'pending-orders', name: 'Pending Orders' },
      lenses: [{ uriKey: 'pending-orders', name: 'Pending Orders' }],
    },
    { url: '/lathe/resources/orders/lens/pending-orders' },
  );
}

const reply = (fields: Record<string, unknown>, updatedAt: string) => new Response(JSON.stringify({ fields, updatedAt }), { status: 200 });

// Orders' Customer totals: one grouped row per customer, keyed by customer_id, with no record abilities.
function renderTotals() {
  const orders = indexTable('orders');
  const customer = { ...orders.columns[0], key: 'customer_name', attribute: 'customer_name', label: 'Customer', sortable: false, sortKey: 'customer_name', inline: true, inlineRecord: true };
  const totals = { uriKey: 'customer-totals', name: 'Customer Totals', grouped: true as const };

  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition: { ...definition, clickAction: 'ignore' } },
      table: { columns: [customer], titleColumn: 'customer_name', rowKey: 'customer_id', rows: [{ id: 7, title: 'Ada', cells: { customer_name: { value: 'Ada', display: 'Ada' } }, abilities: {}, updatedAt: null }], sortKeys: [] },
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: 1, exact: true, capped: false, estimated: false },
      lens: totals,
      lenses: [totals],
    },
    { url: '/lathe/resources/orders/lens/customer-totals' },
  );
}

describe('inline edits on a lens', () => {
  it('keeps the first edit of a row when a second cell of it saves', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply({ number: { value: 'ORD-7', display: 'ORD-7' } }, '2026-01-15T09:30:01.000Z'))
      .mockResolvedValueOnce(reply({ status: { value: 'pending', display: 'Pending' } }, '2026-01-15T09:30:02.000Z'));
    renderLens();

    await editCell('Number');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Number' });
    fireEvent.change(input, { target: { value: 'ORD-7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });
    expect(cellOf('Number').textContent).toContain('ORD-7');

    await editCell('Status');
    await pick('Pending');
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    expect(cellOf('Status').textContent).toContain('Pending');
    expect(cellOf('Number').textContent).toContain('ORD-7');
  });

  it('shows both edits of a row in the preview panel header', async () => {
    let saves = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = urlOf(input);

      if (url.includes('/field/')) {
        saves++;

        return Promise.resolve(
          saves === 1 ? reply({ number: { value: 'ORD-7', display: 'ORD-7' } }, '2026-01-15T09:30:01.000Z') : reply({ status: { value: 'pending', display: 'Pending' } }, '2026-01-15T09:30:02.000Z'),
        );
      }

      return Promise.resolve(new Response(null, { status: 204 }));
    });
    renderLens();
    firstCell().focus();
    await press(' ');
    await waitFor(() => {
      expect(panel()).not.toBeNull();
    });

    await editCell('Number');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Number' });
    fireEvent.change(input, { target: { value: 'ORD-7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });
    await editCell('Status');
    await pick('Pending');
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    const header = panel().querySelector('header')?.textContent ?? '';
    expect(header).toContain('ORD-7');
    expect(header).toContain('Pending');
  });
});

// After the preview test: its URL update merges into the last page Inertia rendered.
describe('a lens cell saved to its own record', () => {
  it("edits Customer on a grouped row and saves it through the lens's route", async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply({ customer_name: { value: 'Ada King', display: 'Ada King' } }, '2026-12-11T08:00:00.000Z'));
    renderTotals();

    await editCell('Customer');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Customer' });
    fireEvent.change(input, { target: { value: 'Ada King' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    expect(urlOf(fetch.mock.calls[0]?.[0] ?? '')).toBe('/lathe/api/resources/orders/lenses/customer-totals/7/field/customer_name');
    expect(fetch.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(cellOf('Customer').textContent).toContain('Ada King');
  });

  it("keeps Pending Orders' Status saving through the order's own route", async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply({ status: { value: 'pending', display: 'Pending' } }, '2026-01-15T09:30:02.000Z'));
    renderLens();

    await editCell('Status');
    await pick('Pending');
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    expect(urlOf(fetch.mock.calls[0]?.[0] ?? '')).toBe('/lathe/api/resources/orders/2/field/status');
  });
});
