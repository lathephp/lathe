import { __panel } from '@lathephp/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearUndo } from '../index/undo';
import { forgetSaves } from '../index/inlineSave';
import { cellOf, editCell, fakeInertiaServer, indexTable, renderPage } from './support';

beforeEach(() => {
  window.history.replaceState({}, '', '/lathe/resources/orders');
});

afterEach(() => {
  clearUndo();
  forgetSaves();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };
// The workbench's Orders list; the snapshot has no dotted column yet, so Customer email is added to it.
function orders(readOnly = false, address = 'a@x.test', token = 'customer-1') {
  const table = indexTable('orders');
  table.rows.splice(2);
  type Column = (typeof table.columns)[number];
  const number = { ...table.columns.find((column) => column.key === 'number'), inline: true } as Column;
  const email = { ...number, key: 'customer.email', attribute: 'customer.email', label: 'Customer email', sortKey: 'customer.email', refreshesTable: true } as Column;
  table.rows.forEach((row) => {
    row.updatedAt = `order-${String(row.id)}`;
    row.abilities = { ...row.abilities, update: true, inlineEdit: true };
    Object.assign(row.cells, { 'customer.email': { value: address, display: address, updatedAt: token, ...(readOnly ? { readOnly: true } : {}) } });
  });

  return { ...table, columns: [number, email] };
}

function renderRows(readOnly = false) {
  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table: { ...orders(readOnly), sortKeys: [] },
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: 2, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders' },
  );
}

function reply(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

function bodies(fetch: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return fetch.mock.calls.map((call) => JSON.parse(typeof (call[1] as RequestInit).body === 'string' ? ((call[1] as RequestInit).body as string) : '{}') as Record<string, unknown>);
}

async function type(label: string, value: string) {
  fireEvent.change(await screen.findByRole('textbox', { name: label }), { target: { value } });
  fireEvent.keyDown(await screen.findByRole('textbox', { name: label }), { key: 'Enter' });
}

const emailReply = (value: string, token: string) =>
  reply({ field: 'customer.email', fields: { 'customer.email': { value, display: value, updatedAt: token } }, updatedAt: 'order-12' });

async function settled() {
  await waitFor(() => {
    expect(screen.queryByText('Saving…')).toBeNull();
  });
}

describe('an inline cell with its own token', () => {
  it('sends its own token, leaves the row token to the other cells, and moves on to the token it got back', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(emailReply('b@x.test', 'customer-2'))
      .mockResolvedValueOnce(reply({ field: 'number', fields: { number: { value: 'N99', display: 'N99' } }, updatedAt: 'order-12b' }))
      .mockResolvedValueOnce(emailReply('c@x.test', 'customer-3'));
    fakeInertiaServer();
    renderRows();

    await editCell('Customer email');
    await type('Customer email', 'b@x.test');
    await settled();
    await editCell('Number');
    await type('Number', 'N99');
    await settled();
    await editCell('Customer email');
    await type('Customer email', 'c@x.test');
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(3);
    });

    expect(bodies(fetch).map((body) => body._updated_at)).toEqual(['customer-1', 'order-12', 'customer-2']);
  });

  it('undoes a save with the token the save returned for its cell', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(emailReply('b@x.test', 'customer-2')).mockResolvedValueOnce(emailReply('a@x.test', 'customer-3'));
    fakeInertiaServer();
    renderRows();

    await editCell('Customer email');
    await type('Customer email', 'b@x.test');
    await waitFor(() => {
      expect(__panel.toasts.get()[0]?.action).toBeDefined();
    });
    act(() => {
      __panel.toasts.get()[0]?.action?.onClick();
    });

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    expect(bodies(fetch).map((body) => body._updated_at)).toEqual(['customer-1', 'customer-2']);
  });

  it('reads as read-only when the server says so', async () => {
    renderRows(true);

    await editCell('Customer email');
    fireEvent.doubleClick(cellOf('Customer email'));

    expect(screen.queryByRole('textbox', { name: 'Customer email' })).toBeNull();
  });

  it('asks for one reload after a save and shows the new email on both rows', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(emailReply('b@x.test', 'customer-2'));
    const requests = fakeInertiaServer();
    renderRows();
    window.history.replaceState(null, '', '/lathe/resources/orders');

    await editCell('Customer email');
    await type('Customer email', 'b@x.test');
    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    await act(async () => {
      requests[0]?.respond(200, {
        component: 'Resources/Index',
        url: '/lathe/resources/orders',
        props: { table: { ...orders(false, 'b@x.test', 'customer-2'), sortKeys: [] } },
      });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(cellOf('Customer email', 1).textContent).toContain('b@x.test');
    });
    expect(requests).toHaveLength(1);
  });
});
