import { router } from '@inertiajs/react';
import { queryClient } from '@lathephp/core';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LayoutBlock, PanelBlock, TabGroupBlock } from '../fields/types';
import { choose, editCell, indexTable, pick, renderPage } from './support';

afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
});

const resource = { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', abilities: { create: true } };

function itemsField(overrides: Record<string, unknown> = {}) {
  return {
    key: 'items',
    attribute: 'items',
    label: 'Items',
    component: 'has-many-field',
    sortable: false,
    computed: false,
    nullable: false,
    stacked: false,
    fullWidth: false,
    columnSpan: null,
    indexWidth: null,
    borderless: false,
    compact: false,
    textAlign: 'left',
    placeholder: null,
    help: null,
    helpWidth: null,
    wrapping: false,
    section: null,
    autocomplete: null,
    meta: {},
    collapsible: false,
    collapsed: false,
    perPageOptions: null,
    withCount: false,
    kind: 'hasMany',
    relationship: 'items',
    resource: 'order-items',
    singularLabel: 'Order Item',
    pluralLabel: 'Order Items',
    ...overrides,
  };
}

function relationBlock(overrides: Record<string, unknown> = {}): LayoutBlock {
  return { type: 'relation-field', key: 'items', field: itemsField(overrides) } as LayoutBlock;
}

// A second to-many relation, drawn as the first tab so the Items tab starts closed.
const notesBlock = { type: 'relation-field', key: 'notes', field: itemsField({ key: 'notes', attribute: 'notes', label: 'Notes', relationship: 'notes' }) } as LayoutBlock;

const billing: PanelBlock = {
  type: 'panel',
  attribute: 'billing-fields',
  name: 'Billing',
  fields: [],
  toolbar: false,
  collapsible: false,
  collapsed: false,
  hideHeading: true,
  headingInCard: false,
  help: null,
  limit: null,
  columns: null,
  columnSpan: null,
  borderless: false,
};

function inTabs(block: LayoutBlock): LayoutBlock {
  const tab = (attribute: string, label: string, items: LayoutBlock[]) => ({ attribute, label, icon: null, badge: null, badgeType: null, columns: null, borderless: false, items });

  return {
    type: 'tab-group',
    attribute: 'tab-group-1',
    label: null,
    queryKey: 'tab',
    activeTab: 0,
    vertical: false,
    contained: false,
    columnSpan: null,
    tabs: [tab('billing', 'Billing', [billing]), tab('items', 'Items', [block])],
  };
}

function renderDetail(layout: LayoutBlock[]) {
  return renderPage('Resources/Detail', {
    resource,
    record: { id: 12, title: 'ORD-00012', subtitle: '', avatar: null, fields: [], layout, abilities: { view: true, update: false, delete: false, replicate: false, restore: false, forceDelete: false }, trashed: false },
    breadcrumbs: [],
  });
}

const columns = [
  { key: 'product', attribute: 'product', label: 'Product', component: 'text-field', sortable: false, sortKey: 'product.name', textAlign: 'left' },
  { key: 'quantity', attribute: 'quantity', label: 'Quantity', component: 'text-field', sortable: true, sortKey: 'quantity', textAlign: 'right' },
];

function row(id: number, product: string, quantity: number) {
  return {
    id,
    title: String(id),
    cells: { product: { value: product, display: product }, quantity: { value: quantity, display: String(quantity) } },
    abilities: { view: true },
    related_id: id,
  };
}

const items = [row(41, 'Autem blanditiis', 2), row(40, 'Ea ducimus', 4)];

interface Reply {
  rows?: ReturnType<typeof row>[];
  count?: { value: number; exact: boolean; capped: boolean; estimated: boolean };
  add?: boolean;
  searchable?: boolean;
  hasMore?: boolean;
  filters?: unknown[];
}

const filterBase = { remote: false, immediate: false, placement: 'panel', default: null };
const statusFilter = { ...filterBase, key: 'status', name: 'Status', component: 'multi-select-filter', options: [{ label: 'Pending', value: 'pending' }, { label: 'Paid', value: 'paid' }], token: 'status', kind: 'multiple' };
const customerFilter = { ...filterBase, key: 'customer', name: 'Customer', component: 'select-filter', options: null, remote: true, token: 'customer', kind: 'relation' };
const placedFilter = { ...filterBase, key: 'placed', name: 'Placed', component: 'date-filter', options: [], token: 'placed', kind: 'date' };

/** Answers the panel's three endpoints and records every URL asked for. */
function answer({ rows = items, count = { value: 7, exact: true, capped: false, estimated: false }, add = true, searchable = true, hasMore = false, filters = [] }: Reply = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = url.includes('/relate-authorization')
      ? { items: { add, attach: false, attachAny: false } }
      : url.includes('/options')
        ? { options: [{ label: 'Ann Taylor', value: 12 }], hasMore: false }
        : url.includes('/filters')
        ? { filters }
        : { columns, sortKeys: ['quantity'], rows, count, page: 1, perPage: 25, perPageOptions: [25, 50, 100], hasMore, searchable };

    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
}

function listCalls(fetch: ReturnType<typeof answer>): string[] {
  return fetch.mock.calls
    .map(([input]) => (typeof input === 'string' ? input : ''))
    .filter((url) => url.startsWith('/lathe/api/resources/orders/12/items'));
}

/** Focuses a tab's filter bar and waits for its editor to take over. */
async function focusBar(name: string): Promise<HTMLInputElement> {
  act(() => {
    screen.getByRole('searchbox', { name }).focus();
  });

  return screen.findByRole<HTMLInputElement>('combobox', { name });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

describe('relation panel', () => {
  it('loads its rows once when it is on screen', async () => {
    const fetch = answer();
    renderDetail([relationBlock()]);

    expect(await screen.findByText('Autem blanditiis')).toBeTruthy();
    expect(screen.getByText('Ea ducimus')).toBeTruthy();
    expect(listCalls(fetch)).toEqual(['/lathe/api/resources/orders/12/items']);
  });

  it('draws no empty toolbar when the relation has no search, filters or pivot actions', async () => {
    answer({ searchable: false });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    const card = screen.getByRole('region', { name: 'Items table' }).parentElement;
    const empty = Array.from(card?.children ?? []).filter((child) => child.childElementCount === 0 && child.textContent === '');

    expect(empty).toEqual([]);
  });

  it('waits for its tab to open before it loads', async () => {
    const fetch = answer();
    renderDetail([notesBlock, inTabs(relationBlock())]);
    await settle();

    expect(listCalls(fetch)).toEqual([]);

    fireEvent.click(screen.getByRole('tab', { name: 'Items' }));

    expect(await within(screen.getByRole('tabpanel', { name: 'Items' })).findByText('Autem blanditiis')).toBeTruthy();
    expect(listCalls(fetch)).toEqual(['/lathe/api/resources/orders/12/items']);
  });

  it('loads at once when the URL opens its tab', async () => {
    window.history.replaceState(null, '', '/lathe/resources/orders/12?tab=items');
    const fetch = answer();
    renderDetail([notesBlock, inTabs(relationBlock())]);

    expect(await within(screen.getByRole('tabpanel', { name: 'Items' })).findByText('Autem blanditiis')).toBeTruthy();
    expect(listCalls(fetch)).toEqual(['/lathe/api/resources/orders/12/items']);
  });

  it('opens the tab that holds the relation the URL names when no tab has that key', async () => {
    window.history.replaceState(null, '', '/lathe/resources/orders/12?tab=items');
    const fetch = answer();
    const group = inTabs(relationBlock()) as TabGroupBlock;
    group.tabs = group.tabs.map((tab) => (tab.attribute === 'items' ? { ...tab, attribute: 'order-lines', label: 'Order lines' } : tab));
    renderDetail([notesBlock, group]);

    expect(await within(screen.getByRole('tabpanel', { name: 'Items' })).findByText('Autem blanditiis')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Items' }).getAttribute('aria-selected')).toBe('true');
    expect(listCalls(fetch)).toEqual(['/lathe/api/resources/orders/12/items']);
  });

  it('sorts by a column header through the endpoint, without a page visit', async () => {
    const fetch = answer();
    const visit = vi.spyOn(router, 'visit');
    const get = vi.spyOn(router, 'get');
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    fireEvent.click(screen.getByRole('button', { name: 'Quantity' }));
    await waitFor(() => {
      expect(listCalls(fetch).at(-1)).toBe('/lathe/api/resources/orders/12/items?sort=quantity');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Quantity' }));
    await waitFor(() => {
      expect(listCalls(fetch).at(-1)).toBe('/lathe/api/resources/orders/12/items?sort=-quantity');
    });

    expect(visit).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });

  it('searches after the typing stops', async () => {
    const fetch = answer();
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search items' }), { target: { value: 'ea' } });

    expect(listCalls(fetch)).toHaveLength(1);
    await waitFor(() => {
      expect(listCalls(fetch).at(-1)).toBe('/lathe/api/resources/orders/12/items?q=ea');
    });
  });

  it('filters its rows with the filter bar, with no page visit', async () => {
    const fetch = answer({ filters: [statusFilter, customerFilter, placedFilter] });
    const visit = vi.spyOn(router, 'visit');
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    expect(screen.queryByRole('button', { name: 'Filters' })).toBeNull();
    const input = await focusBar('Search items');
    fireEvent.change(input, { target: { value: 'status:pending' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByText('Status: Pending')).toBeTruthy();
    await waitFor(() => {
      expect(decodeURIComponent(listCalls(fetch).at(-1) ?? '')).toBe('/lathe/api/resources/orders/12/items?filter[status]=pending');
    });
    expect(screen.getByRole('button', { name: 'Filter 1' })).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
  });

  it('opens the bar\'s list of filters from its Filter button', async () => {
    answer({ filters: [statusFilter, customerFilter, placedFilter] });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));

    expect(await screen.findByRole('option', { name: /^Status/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /^Customer/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /^Placed/ })).toBeTruthy();
  });

  it('keeps a remote filter\'s chip named by its record after the rows load', async () => {
    const fetch = answer({ filters: [statusFilter, customerFilter, placedFilter] });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    const input = await focusBar('Search items');
    fireEvent.change(input, { target: { value: 'customer:ann' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(decodeURIComponent(listCalls(fetch).at(-1) ?? '')).toBe('/lathe/api/resources/orders/12/items?filter[customer]=12');
    });
    await settle();
    expect(screen.getByText('Customer: Ann Taylor')).toBeTruthy();
  });

  it('keeps each tab\'s chips to its own rows, and keeps them across a tab switch', async () => {
    const fetch = answer({ filters: [statusFilter] });
    renderDetail([notesBlock, relationBlock()]);
    const notes = screen.getByRole('tabpanel', { name: 'Notes' });
    await within(notes).findByText('Autem blanditiis');

    const input = await focusBar('Search notes');
    fireEvent.change(input, { target: { value: 'status:paid' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(fetch.mock.calls.some(([url]) => typeof url === 'string' && decodeURIComponent(url).endsWith('/notes?filter[status]=paid'))).toBe(true);
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Items' }));
    await within(screen.getByRole('tabpanel', { name: 'Items' })).findByText('Autem blanditiis');
    expect(listCalls(fetch)).toEqual(['/lathe/api/resources/orders/12/items']);
    expect(within(screen.getByRole('tabpanel', { name: 'Items' })).queryByText('Status: Paid')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    expect(within(notes).getByText('Status: Paid')).toBeTruthy();
  });

  it('names an inline cell as the index does, its option label then what a change does', async () => {
    const { columns: orderColumns, rows: orderRows } = indexTable('orders');
    const pending = orderRows.find((row) => 'status' in row.cells && row.cells.status.value === 'pending');
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : '';
      const body = url.includes('/relate-authorization')
        ? {}
        : url.includes('/filters')
          ? { filters: [] }
          : { columns: orderColumns, sortKeys: [], rows: [{ ...pending, related_id: pending?.id }], count: null, page: 1, perPage: 25, perPageOptions: [25], hasMore: false, searchable: false };

      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    renderDetail([relationBlock({ resource: 'orders' })]);

    expect(await screen.findByRole('gridcell', { name: 'Status: Pending. Change status' })).toBeTruthy();
  });

  it('saves two inline cells of one related row in turn, the second with the token the first got back', async () => {
    const { columns: orderColumns, rows: orderRows } = indexTable('orders');
    const columns = orderColumns.map((column) => (column.key === 'number' ? { ...column, inline: true } : 'meter' in column ? { ...column, meter: null } : column));
    const [row] = orderRows;
    // The token chain is the point here: the shipped order offers every status, not only its own.
    delete (row?.cells as Record<string, { options?: unknown }> | undefined)?.status?.options;
    const patches: { url: string; body: Record<string, unknown> }[] = [];
    const answers: ((response: Response) => void)[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : '';

      if (init?.method === 'PATCH') {
        patches.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });

        return new Promise<Response>((resolve) => answers.push(resolve));
      }

      const body = url.includes('/relate-authorization')
        ? {}
        : url.includes('/filters')
          ? { filters: [] }
          : { columns, sortKeys: [], rows: [{ ...row, related_id: row?.id }], count: null, page: 1, perPage: 25, perPageOptions: [25], hasMore: false, searchable: false };

      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    renderDetail([relationBlock({ resource: 'orders' })]);
    await screen.findByRole('gridcell', { name: /^Status: / });

    await editCell('Number');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Number' });
    fireEvent.change(input, { target: { value: 'ORD-7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await editCell('Status');
    await pick('Pending');
    await waitFor(() => {
      expect(patches).toHaveLength(1);
    });

    answers[0]?.(new Response(JSON.stringify({ fields: { number: { value: 'ORD-7', display: 'ORD-7' } }, updatedAt: '2026-01-15T09:30:01.000Z' })));
    await waitFor(() => {
      expect(patches).toHaveLength(2);
    });
    answers[1]?.(new Response(JSON.stringify({ fields: { status: { value: 'pending', display: 'Pending' } }, updatedAt: '2026-01-15T09:30:02.000Z' })));

    expect(patches.map((patch) => [patch.url, patch.body._updated_at])).toEqual([
      [`/lathe/api/resources/orders/${String(row?.id)}/field/number`, row?.updatedAt],
      [`/lathe/api/resources/orders/${String(row?.id)}/field/status`, '2026-01-15T09:30:01.000Z'],
    ]);
  });

  it('saves a dotted cell of a related row against its own token and keeps the row token for the next cell', async () => {
    const { columns: orderColumns, rows: orderRows } = indexTable('orders');
    const columns = orderColumns.map((column) => (column.key === 'number' ? { ...column, inline: true } : 'meter' in column ? { ...column, meter: null } : column));
    const [row] = orderRows;
    const email = (row?.cells as Record<string, { updatedAt?: string }> | undefined)?.['customer.email'];
    // The customer's token, unlike the order's: the save must send this one.
    if (email !== undefined) {
      email.updatedAt = '2026-01-15T09:30:05.000Z';
    }
    const patches: { url: string; body: Record<string, unknown> }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : '';

      if (init?.method === 'PATCH') {
        patches.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });
        const field = url.includes('customer.email') ? { 'customer.email': { value: 'ada@lovelace.dev', display: 'ada@lovelace.dev', updatedAt: '2026-01-15T09:30:09.000Z' } } : { number: { value: 'ORD-7', display: 'ORD-7' } };

        return Promise.resolve(new Response(JSON.stringify({ fields: field, updatedAt: row?.updatedAt })));
      }

      const body = url.includes('/relate-authorization')
        ? {}
        : url.includes('/filters')
          ? { filters: [] }
          : { columns, sortKeys: [], rows: [{ ...row, related_id: row?.id }], count: null, page: 1, perPage: 25, perPageOptions: [25], hasMore: false, searchable: false };

      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    renderDetail([relationBlock({ resource: 'orders' })]);
    await screen.findByRole('gridcell', { name: /^Customer email: / });

    await editCell('Customer email');
    const address = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Customer email' });
    fireEvent.change(address, { target: { value: 'ada@lovelace.dev' } });
    fireEvent.keyDown(address, { key: 'Enter' });
    await waitFor(() => {
      expect(patches).toHaveLength(1);
    });
    await editCell('Number');
    const number = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Number' });
    fireEvent.change(number, { target: { value: 'ORD-7' } });
    fireEvent.keyDown(number, { key: 'Enter' });
    await waitFor(() => {
      expect(patches).toHaveLength(2);
    });

    expect(patches.map((patch) => [patch.url, patch.body._updated_at])).toEqual([
      [`/lathe/api/resources/orders/${String(row?.id)}/field/customer.email`, '2026-01-15T09:30:05.000Z'],
      [`/lathe/api/resources/orders/${String(row?.id)}/field/number`, row?.updatedAt],
    ]);
  });

  it('says why the server refused a search, and still searches after Reset', async () => {
    const long = 'x'.repeat(300);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : '';
      const refused = url.includes(`q=${long}`);
      const body = url.includes('/relate-authorization')
        ? { items: { add: false, attach: false, attachAny: false } }
        : url.includes('/filters')
          ? { filters: [statusFilter] }
          : refused
            ? { message: 'The search term may not be longer than 100 characters.', errors: { q: ['The search term may not be longer than 100 characters.'] } }
            : { columns, sortKeys: ['quantity'], rows: url.includes('q=ea') ? [items[1]] : items, count: null, page: 1, perPage: 25, perPageOptions: [25], hasMore: false, searchable: true };

      return Promise.resolve(new Response(JSON.stringify(body), { status: refused ? 422 : 200 }));
    });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    const input = await focusBar('Search items');
    fireEvent.change(input, { target: { value: long } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect((await screen.findByRole('alert')).textContent).toContain('The search term may not be longer than 100 characters.');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await screen.findByText('Autem blanditiis');

    fireEvent.change(screen.getByRole('combobox', { name: 'Search items' }), { target: { value: 'ea' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search items' }), { key: 'Enter' });
    await waitFor(() => {
      expect(listCalls(fetch).at(-1)).toBe('/lathe/api/resources/orders/12/items?q=ea');
    });
    await waitFor(() => {
      expect(screen.queryByText('Autem blanditiis')).toBeNull();
    });
    expect(screen.getByText('Ea ducimus')).toBeTruthy();
  });

  it('searches again after a refused search, with no Reset', async () => {
    const long = 'x'.repeat(300);
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : '';
      const refused = url.includes(`q=${long}`);
      const body = url.includes('/relate-authorization')
        ? { items: { add: false, attach: false, attachAny: false } }
        : url.includes('/filters')
          ? { filters: [statusFilter] }
          : refused
            ? { message: 'The search term may not be longer than 100 characters.', errors: { q: ['The search term may not be longer than 100 characters.'] } }
            : { columns, sortKeys: ['quantity'], rows: url.includes('q=ea') ? [items[1]] : items, count: null, page: 1, perPage: 25, perPageOptions: [25], hasMore: false, searchable: true };

      return Promise.resolve(new Response(JSON.stringify(body), { status: refused ? 422 : 200 }));
    });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    const input = await focusBar('Search items');
    fireEvent.change(input, { target: { value: long } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect((await screen.findByRole('alert')).textContent).toContain('The search term may not be longer than 100 characters.');

    fireEvent.change(screen.getByRole('combobox', { name: 'Search items' }), { target: { value: 'ea' } });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search items' }), { key: 'Enter' });
    await waitFor(() => {
      expect(listCalls(fetch).at(-1)).toBe('/lathe/api/resources/orders/12/items?q=ea');
    });
    await waitFor(() => {
      expect(screen.queryByText('Autem blanditiis')).toBeNull();
    });
    expect(screen.getByText('Ea ducimus')).toBeTruthy();
  });

  it('shows no filter bar when the related Resource has no filters and nothing to search', async () => {
    answer({ searchable: false });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    expect(document.querySelector('[data-lathe-filter-bar]')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('shows a filter bar with no search when the related Resource has filters only', async () => {
    answer({ searchable: false, filters: [statusFilter] });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    expect(await screen.findByRole('searchbox', { name: 'Filter items' })).toBeTruthy();
  });

  it('asks for another page size from the footer', async () => {
    const fetch = answer({ hasMore: true });
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    await choose(screen.getByRole('combobox', { name: 'Per page' }), '50');

    await waitFor(() => {
      expect(listCalls(fetch).at(-1)).toBe('/lathe/api/resources/orders/12/items?per_page=50');
    });
  });

  it('offers no page size while the rows fit on the smallest page', async () => {
    answer();
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    expect(screen.queryByRole('combobox', { name: 'Per page' })).toBeNull();
    expect(screen.queryByText('Per page')).toBeNull();
  });

  it('loads a collapsed panel only once its tab opens, and shows it open there', async () => {
    const fetch = answer();
    renderDetail([notesBlock, relationBlock({ collapsible: true, collapsed: true })]);
    await settle();

    expect(listCalls(fetch)).toEqual([]);

    fireEvent.click(screen.getByRole('tab', { name: 'Items' }));

    expect(await within(screen.getByRole('tabpanel', { name: 'Items' })).findByText('Autem blanditiis')).toBeTruthy();
    expect(listCalls(fetch)).toEqual(['/lathe/api/resources/orders/12/items']);
  });

  it('draws its tab row and table in one card, with Create at the end of the tab row', async () => {
    answer();
    renderDetail([relationBlock()]);
    await screen.findByText('Autem blanditiis');

    const tabRow = screen.getByRole('tablist').parentElement as HTMLElement;
    const card = tabRow.parentElement as HTMLElement;

    await waitFor(() => {
      expect(within(tabRow).getByRole('link', { name: 'Create' }).getAttribute('href')).toBe('/lathe/resources/order-items/new?via=orders/12/items');
      expect(within(tabRow).getByRole('link', { name: 'Create' }).classList.contains('cn-button-variant-outline')).toBe(true);
    });
    expect(within(tabRow).queryByRole('region', { name: 'Items table' })).toBeNull();
    expect(within(card).getByRole('region', { name: 'Items table' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Create' })).toHaveLength(1);
  });

  it('shows the count in the header with withCount', async () => {
    answer();
    renderDetail([relationBlock({ withCount: true })]);

    const heading = screen.getByRole('heading', { name: /Items/ });
    expect((await within(heading).findByText('7')).matches('[data-slot="badge"].cn-badge')).toBe(true);
  });

  it('shows a capped count with a plus', async () => {
    answer({ count: { value: 10000, exact: false, capped: true, estimated: false } });
    renderDetail([relationBlock({ withCount: true })]);

    const heading = screen.getByRole('heading', { name: /Items/ });
    expect(await within(heading).findByText('10,000+')).toBeTruthy();
  });

  it('offers Create on an empty panel when the user may add', async () => {
    answer({ rows: [] });
    renderDetail([relationBlock()]);

    expect(await screen.findByText('No Items yet')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Create' }).getAttribute('href')).toBe('/lathe/resources/order-items/new?via=orders/12/items');
    });
  });

  it('draws an empty panel as the style empty state', async () => {
    answer({ rows: [] });
    renderDetail([relationBlock()]);

    const empty = (await screen.findByText('No Items yet')).closest('.cn-empty');
    expect(empty?.getAttribute('data-slot')).toBe('empty');
  });

  it('hides Create when the user may not add', async () => {
    const fetch = answer({ rows: [], add: false });
    renderDetail([relationBlock()]);

    expect(await screen.findByText('No Items yet')).toBeTruthy();
    await waitFor(() => {
      expect(fetch.mock.calls.some(([input]) => typeof input === 'string' && input.includes('/relate-authorization'))).toBe(true);
    });
    await settle();

    expect(screen.queryByRole('link', { name: 'Create' })).toBeNull();
  });

  it.each(['hasManyThrough', 'hasOneThrough', 'belongsToMany', 'morphToMany', 'morphedByMany'])('offers no Create for a %s panel', async (kind) => {
    answer({ rows: [] });
    renderDetail([relationBlock({ kind })]);

    expect(await screen.findByText('No Items yet')).toBeTruthy();
    await settle();

    expect(screen.queryByRole('link', { name: 'Create' })).toBeNull();
  });
});

describe('a customer\'s Orders panel', () => {
  const customers = { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', abilities: { create: true } };
  const ordersBlock = relationBlock({ key: 'orders', attribute: 'orders', label: 'Orders', relationship: 'orders', resource: 'orders', singularLabel: 'Order', pluralLabel: 'Orders' });

  /** Answers the panel's endpoints with the workbench Orders table, and records every URL asked for. */
  // A list URL holding `emptyWhen` answers no rows, as a filter that matches nothing does.
  function answerOrders(filters: unknown[] = [], emptyWhen?: string) {
    const { columns: orderColumns, rows: orderRows } = indexTable('orders');

    return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : '';
      const body = url.includes('/relate-authorization')
        ? { orders: { add: false, attach: false, attachAny: false } }
        : url.includes('/filters')
          ? { filters }
          : {
              columns: orderColumns,
              sortKeys: ['number', 'customer.name', 'total_cents', 'placed_at'],
              rows: emptyWhen !== undefined && decodeURIComponent(url).includes(emptyWhen) ? [] : orderRows.map((row) => ({ ...row, related_id: row.id })),
              count: null,
              page: 1,
              perPage: 25,
              perPageOptions: [25],
              hasMore: false,
              searchable: true,
            };

      return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
  }

  function orderCalls(fetch: ReturnType<typeof answerOrders>): string[] {
    return fetch.mock.calls
      .map(([input]) => (typeof input === 'string' ? decodeURIComponent(input) : ''))
      .filter((url) => url.startsWith('/lathe/api/resources/customers/3/orders'));
  }

  function renderCustomer() {
    return renderPage('Resources/Detail', {
      resource: customers,
      record: { id: 3, title: 'Grace Hopper', subtitle: '', avatar: null, fields: [], layout: [ordersBlock], abilities: { view: true, update: false, delete: false, replicate: false, restore: false, forceDelete: false }, trashed: false },
      breadcrumbs: [],
    });
  }

  it('draws its rows in the index\'s grid, a sortable header through the index\'s sort button', async () => {
    answerOrders();
    renderCustomer();
    await screen.findByText('ORD-00000002');

    expect(screen.getByRole('grid').hasAttribute('data-lathe-table')).toBe(true);
    const number = screen.getByRole('columnheader', { name: 'Number' });
    const button = within(number).getByRole('button', { name: 'Number' });
    expect(number.getAttribute('aria-sort')).toBe('none');
    expect(screen.getByRole('columnheader', { name: 'Status' }).hasAttribute('aria-sort')).toBe(false);
    expect(button.parentElement).toBe(number);
    expect(button.classList.contains('lathe-sort')).toBe(true);
    expect(Array.from(button.querySelectorAll('svg path'), (path) => path.getAttribute('d'))).toEqual(['M4 1 7.5 5.5h-7z', 'M4 13 .5 8.5h7z']);
  });

  it('keeps a sort clicked while the filter bar is still sending its chip', async () => {
    const fetch = answerOrders([statusFilter]);
    renderCustomer();
    await screen.findByText('ORD-00000002');

    const input = await focusBar('Search orders');
    fireEvent.change(input, { target: { value: 'status:pending' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Status: Pending')).toBeTruthy();
    // Inside the bar's debounce: its chip arrives after the sort.
    fireEvent.click(screen.getByRole('button', { name: 'Number' }));

    await waitFor(() => {
      expect(orderCalls(fetch).at(-1)).toBe('/lathe/api/resources/customers/3/orders?sort=number&filter[status]=pending');
    });
    expect(screen.getByRole('columnheader', { name: 'Number' }).getAttribute('aria-sort')).toBe('ascending');
  });

  it('keeps the sort when Clear filters empties a filtered panel', async () => {
    const fetch = answerOrders([statusFilter], 'filter[status]');
    renderCustomer();
    await screen.findByText('ORD-00000002');

    fireEvent.click(screen.getByRole('button', { name: 'Number' }));
    await waitFor(() => {
      expect(orderCalls(fetch).at(-1)).toBe('/lathe/api/resources/customers/3/orders?sort=number');
    });
    const input = await focusBar('Search orders');
    fireEvent.change(input, { target: { value: 'status:pending' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));

    await waitFor(() => {
      expect(orderCalls(fetch).at(-1)).toBe('/lathe/api/resources/customers/3/orders?sort=number');
    });
    expect(await screen.findByText('ORD-00000002')).toBeTruthy();
  });

  it('sorts by Number ascending then descending, keeping its chips, with no page visit', async () => {
    const fetch = answerOrders([statusFilter]);
    const visit = vi.spyOn(router, 'visit');
    const get = vi.spyOn(router, 'get');
    renderCustomer();
    await screen.findByText('ORD-00000002');

    const input = await focusBar('Search orders');
    fireEvent.change(input, { target: { value: 'status:pending' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByText('Status: Pending')).toBeTruthy();
    await waitFor(() => {
      expect(orderCalls(fetch).at(-1)).toBe('/lathe/api/resources/customers/3/orders?filter[status]=pending');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Number' }));
    await waitFor(() => {
      expect(orderCalls(fetch).at(-1)).toBe('/lathe/api/resources/customers/3/orders?sort=number&filter[status]=pending');
    });
    expect(screen.getByRole('columnheader', { name: 'Number' }).getAttribute('aria-sort')).toBe('ascending');

    fireEvent.click(screen.getByRole('button', { name: 'Number' }));
    await waitFor(() => {
      expect(orderCalls(fetch).at(-1)).toBe('/lathe/api/resources/customers/3/orders?sort=-number&filter[status]=pending');
    });
    expect(screen.getByRole('columnheader', { name: 'Number' }).getAttribute('aria-sort')).toBe('descending');
    expect(screen.getByText('Status: Pending')).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
