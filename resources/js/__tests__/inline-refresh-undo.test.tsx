import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearUndo } from '../index/undo';
import { urlOf } from './preview-support';
import { cellOf, editCell, fakeInertiaServer, indexTable, pick, renderPage, type FakeRequest } from './support';

// A Status save on Orders' Pending tab reloads the list through a real partial visit: the saved
// order leaves, and its Undo brings it back with the counts.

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
  vi.unstubAllGlobals();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };
const exact = (value: number) => ({ count: { value, exact: true, capped: false, estimated: false } });
const tabs = {
  items: [
    { key: 'pending', name: 'Pending', icon: null, badge: null, badgeType: 'warning', deferredBadge: true },
    { key: 'paid', name: 'Paid', icon: null, badge: null, badgeType: null, deferredBadge: true },
  ],
  active: 'pending',
  saved: [],
  activeSaved: null,
};

// The workbench's pending order, alone on the Pending tab.
function pendingTable(rows: 0 | 1) {
  const table = indexTable('orders');
  table.rows.splice(0, 1);
  table.rows.splice(rows);

  return { ...table, sortKeys: [] };
}

function renderPending() {
  renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table: pendingTable(1),
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: 1, exact: true, capped: false, estimated: false },
      tabs,
      tabCounts: { pending: exact(3), paid: exact(2) },
    },
    { url: '/lathe/resources/orders?tab=pending' },
  );
}

async function answer(request: FakeRequest | undefined, rows: 0 | 1, pending: number, paid: number) {
  await act(async () => {
    request?.respond(200, {
      component: 'Resources/Index',
      url: '/lathe/resources/orders?tab=pending',
      props: { table: pendingTable(rows), state: { page: 1, perPage: 25, hasMorePages: false }, count: { value: rows, exact: true, capped: false, estimated: false }, tabCounts: { pending: exact(pending), paid: exact(paid) } },
    });
    await Promise.resolve();
  });
}

function railTabs(): string[] {
  const rail = screen.getAllByRole('navigation', { name: 'Views' })[0] as HTMLElement;

  return Array.from(rail.querySelectorAll('[data-tab]'), (tab) => tab.textContent);
}

const rowCount = () => document.querySelectorAll('tbody tr[data-row]').length;

describe('Undo after the saved row left the list', () => {
  it('saves Pending with the undo token and reloads, bringing the order back with the counts', async () => {
    const patches: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (init?.method === 'PATCH') {
        const body = JSON.parse(init.body as string) as Record<string, unknown>;
        patches.push(body);
        const value = body.value as string;

        return Promise.resolve(
          new Response(JSON.stringify({ field: 'status', fields: { status: { value, display: value } }, updatedAt: `t${String(patches.length)}`, ...(value === 'paid' ? { undo: 'grant-1' } : {}) }), { status: 200 }),
        );
      }

      return Promise.resolve(new Response(urlOf(input).includes('/preview') ? '{}' : null, { status: 204 }));
    });
    renderPending();
    expect(railTabs()).toEqual(['Pending3', 'Paid2']);

    await editCell('Status');
    await pick('Paid');
    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect(requests[0]?.headers['X-Inertia-Partial-Data']).toBe('table,state,count,tabCounts,summaries,navigationBadges');
    await answer(requests[0], 0, 2, 3);

    expect(rowCount()).toBe(0);
    expect(railTabs()).toEqual(['Pending2', 'Paid3']);

    act(() => {
      __panel.toasts.get().find((toast) => toast.action !== undefined)?.action?.onClick();
    });
    await waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    expect(patches[1]).toEqual({ value: 'pending', _undo: 'grant-1', _updated_at: 't1' });
    await answer(requests[1], 1, 3, 2);

    expect(rowCount()).toBe(1);
    expect(railTabs()).toEqual(['Pending3', 'Paid2']);
  });
});

describe('The cell cursor once the saved row left the list', () => {
  it('lands on the same column of the row that rose into its place', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
      Promise.resolve(
        init?.method === 'PATCH'
          ? new Response(JSON.stringify({ field: 'status', fields: { status: { value: 'paid', display: 'paid' } }, updatedAt: 't1' }), { status: 200 })
          : new Response(urlOf(input).includes('/preview') ? '{}' : null, { status: 204 }),
      ),
    );
    // The pending order first, then the shipped one, which stays once the pending one leaves.
    const both = () => {
      const table = indexTable('orders');
      table.rows.reverse();

      return { ...table, sortKeys: [] };
    };
    renderPage(
      'Resources/Index',
      {
        resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
        table: both(),
        state: { page: 1, perPage: 25, hasMorePages: false },
        count: { value: 2, exact: true, capped: false, estimated: false },
        tabs,
        tabCounts: { pending: exact(3), paid: exact(2) },
      },
      { url: '/lathe/resources/orders?tab=pending' },
    );

    await editCell('Status');
    await pick('Paid');
    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    const left = both();
    left.rows.splice(0, 1);
    await act(async () => {
      requests[0]?.respond(200, {
        component: 'Resources/Index',
        url: '/lathe/resources/orders?tab=pending',
        props: { table: left, state: { page: 1, perPage: 25, hasMorePages: false }, count: { value: 1, exact: true, capped: false, estimated: false }, tabCounts: { pending: exact(2), paid: exact(3) } },
      });
      await Promise.resolve();
    });

    expect(rowCount()).toBe(1);
    await waitFor(() => {
      expect(document.activeElement).toBe(cellOf('Status', 0));
    });
    expect(cellOf('Status', 0).tabIndex).toBe(0);
  });
});
