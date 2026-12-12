import { router } from '@inertiajs/react';
import { __panel, queryClient } from '@lathephp/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LayoutBlock } from '../fields/types';
import { forgetSaves } from '../index/inlineSave';
import { clearUndo } from '../index/undo';
import { cellOf, editCell, indexTable, renderPage } from './support';

beforeEach(() => {
  __panel.toasts.set([]);
});

afterEach(() => {
  queryClient.clear();
  clearUndo();
  forgetSaves();
  vi.restoreAllMocks();
});

const tags = {
  key: 'tags',
  attribute: 'tags',
  label: 'Tags',
  component: 'morph-to-many-field',
  sortable: false,
  meta: {},
  collapsible: false,
  collapsed: false,
  perPageOptions: null,
  withCount: false,
  kind: 'morphToMany',
  relationship: 'tags',
  resource: 'tags',
  singularLabel: 'Tag',
  pluralLabel: 'Tags',
};

/**
 * The Tags panel's reply with tag-4 at `position`, built from the server's real text and number
 * cells. The customer-totals lens's name column reads as the tag's Name, and its count column as
 * the pivot Position. The row lets the user update the tag itself, so only the attach flag can
 * hold the cell back.
 */
function panel(position: number) {
  const table = indexTable('customer-totals');
  const [name, count] = ['customer_name', 'orders_count'].map((key) => table.columns.find((column) => column.key === key));
  const [first] = table.rows;

  if (first === undefined) {
    throw new Error('The customer-totals snapshot has no rows.');
  }

  const row = { ...first, id: 4, title: 'tag-4', abilities: { view: true, update: true }, related_id: 4, pivot_id: 31 };
  row.cells.customer_name = { value: 'tag-4', display: 'tag-4' };
  row.cells.orders_count = { value: position, display: String(position) };

  return {
    columns: [
      { ...name, label: 'Name' },
      { ...count, attribute: 'position', label: 'Position', inline: true, pivot: true },
    ],
    sortKeys: [],
    rows: [row],
    count: null,
    page: 1,
    perPage: 25,
    perPageOptions: [25],
    hasMore: false,
    searchable: false,
  };
}

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/**
 * Answers the Tags panel of product 1, and the pivot PUT with `put`'s status. A save that passes
 * moves the position the next list read returns, as the server does.
 */
function server({ attach = true, put = 200 }: { attach?: boolean; put?: number } = {}) {
  let position = 0;
  const calls: Call[] = [];

  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : '';
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { pivot?: { position?: number } }) : null;
    calls.push({ url, method, body });

    if (method === 'PUT') {
      if (put !== 200) {
        return Promise.resolve(new Response(JSON.stringify({ message: 'The Position field must not be greater than 1000.', errors: { 'pivot.position': ['The Position field must not be greater than 1000.'] } }), { status: put }));
      }

      position = body?.pivot?.position ?? position;

      return Promise.resolve(new Response(JSON.stringify({ updated: true }), { status: 200 }));
    }

    const reply = url.includes('/relate-authorization')
      ? { tags: { add: false, attach, attachAny: false, detach: false } }
      : url.includes('/filters')
        ? { filters: [] }
        : panel(position);

    return Promise.resolve(new Response(JSON.stringify(reply), { status: 200 }));
  });

  return calls;
}

function renderProduct(field: Record<string, unknown> = tags) {
  return renderPage('Resources/Detail', {
    resource: { uriKey: 'products', label: 'Products', singularLabel: 'Product', abilities: { create: true } },
    record: {
      id: 1,
      title: 'Product 1',
      subtitle: '',
      avatar: null,
      fields: [],
      layout: [{ type: 'relation-field', key: 'tags', field } as unknown as LayoutBlock],
      abilities: { view: true, update: false, delete: false, replicate: false, restore: false, forceDelete: false },
      trashed: false,
    },
    breadcrumbs: [],
  });
}

const writes = (calls: Call[]) => calls.filter((call) => call.method !== 'GET').map(({ url, method, body }) => ({ url, method, body }));

async function type(value: string) {
  await editCell('Position');
  const input = await screen.findByRole<HTMLInputElement>('spinbutton', { name: 'Position' });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('relation pivot inline cell', () => {
  it('saves a typed Position through the pivot route on Enter and reads the new value', async () => {
    const calls = server();
    renderProduct();
    await screen.findByRole('gridcell', { name: 'Position: 0. Change position' });

    await type('7');

    await waitFor(() => {
      expect(cellOf('Position').textContent).toBe('7');
    });
    expect(writes(calls)).toEqual([{ url: '/lathe/api/resources/products/1/tags/4/pivot?pivot_id=31', method: 'PUT', body: { pivot: { position: 7 } } }]);
    expect(cellOf('Position').querySelector('[data-inline-cell]')).not.toBeNull();
  });

  it('shows the max message on a refused Position, and the cell reads its old value after Escape', async () => {
    server({ put: 422 });
    renderProduct();
    await screen.findByRole('gridcell', { name: 'Position: 0. Change position' });

    await type('5000');

    expect((await screen.findByRole('alert')).textContent).toBe('The Position field must not be greater than 1000.');
    expect(screen.getByRole('alert').closest('[data-inline-error]')).not.toBeNull();
    fireEvent.keyDown(await screen.findByRole('spinbutton', { name: 'Position' }), { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(cellOf('Position').textContent).toBe('0');
  });

  it('shows Position as plain text to a user who may not attach tags', async () => {
    const calls = server({ attach: false });
    renderProduct();
    await screen.findByText('tag-4');
    await waitFor(() => {
      expect(calls.some((call) => call.url.includes('/relate-authorization'))).toBe(true);
    });

    expect(cellOf('Position').querySelector('[data-inline-cell]')).toBeNull();
    expect(screen.queryByRole('gridcell', { name: /^Position: / })).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole('grid').hasAttribute('data-grid-ready')).toBe(true);
    });
    fireEvent.doubleClick(cellOf('Position'));
    expect(screen.queryByRole('spinbutton', { name: 'Position' })).toBeNull();
  });

  it('reloads only the record after a Position save in a panel that refreshes it', async () => {
    server();
    const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    renderProduct({ ...tags, refreshesRecord: true });
    await screen.findByRole('gridcell', { name: 'Position: 0. Change position' });

    await type('5');

    await waitFor(() => {
      expect(reload.mock.calls).toEqual([[{ only: ['record'] }]]);
    });
  });

  it('puts the previous Position back through the pivot route on Undo', async () => {
    const calls = server();
    renderProduct();
    await screen.findByRole('gridcell', { name: 'Position: 0. Change position' });
    await type('7');
    await waitFor(() => {
      expect(cellOf('Position').textContent).toBe('7');
    });

    const undo = __panel.toasts.get().find((toast) => toast.action?.label === 'Undo');
    act(() => {
      undo?.action?.onClick();
    });

    await waitFor(() => {
      expect(cellOf('Position').textContent).toBe('0');
    });
    expect(writes(calls)).toEqual([
      { url: '/lathe/api/resources/products/1/tags/4/pivot?pivot_id=31', method: 'PUT', body: { pivot: { position: 7 } } },
      { url: '/lathe/api/resources/products/1/tags/4/pivot?pivot_id=31', method: 'PUT', body: { pivot: { position: 0 } } },
    ]);
  });
});
