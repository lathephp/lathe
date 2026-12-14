import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ActionMeta } from '../actions/types';
import { choose, indexTable, renderPage } from './support';

beforeEach(() => {
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  __panel.toasts.set([]);
});

function field(key: string, label: string, value: unknown, extra: Record<string, unknown> = {}) {
  return { key, attribute: key, label, component: 'text-field', sortable: false, computed: false, nullable: false, stacked: false, fullWidth: false, columnSpan: null, indexWidth: null, borderless: false, compact: false, textAlign: 'left', placeholder: null, help: null, helpWidth: null, wrapping: false, section: null, autocomplete: null, meta: {}, value, ...extra };
}

const products = [
  { value: '1', label: 'Desk lamp' },
  { value: '2', label: 'Notebook' },
  { value: '3', label: 'Pocket knife' },
  { value: '4', label: 'Tote bag' },
];

/** Orders' Items repeater as the server draws it: Product, Quantity, and a Price that follows Product. */
function items(value: unknown[], extra: Record<string, unknown> = {}) {
  return field('items', 'Items', value, {
    component: 'repeater-field',
    mode: 'fields',
    fields: [
      field('product_id', 'Product', null, { component: 'select-field', options: products, searchable: true, required: true }),
      field('quantity', 'Quantity', null, { component: 'number-field', required: true }),
      field('price_cents', 'Price', null, { component: 'currency-field', currency: 'USD', required: true, dependsOn: ['product_id'] }),
    ],
    blocks: [],
    reorderable: true,
    addable: false,
    deletable: true,
    collapsible: false,
    collapsed: false,
    cloneable: false,
    itemNumbers: false,
    confirmRemoval: false,
    grid: 2,
    addButtonText: null,
    rowLabel: { field: 'quantity', fallback: 'Item #{{index}}' },
    max: null,
    ...extra,
  });
}

const twoRows = () => [
  { product_id: 1, quantity: 1, price_cents: '5.00', _key: 11 },
  { product_id: 2, quantity: 2, price_cents: '7.00', _key: 12 },
];

function renderOrderForm(mode: 'create' | 'update' = 'update', rows: unknown[] = twoRows()) {
  return renderPage('Resources/Form', {
    resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', abilities: { create: true } },
    mode,
    id: mode === 'update' ? 12 : null,
    title: mode === 'update' ? 'Update Order' : 'Create Order',
    breadcrumbs: [],
    form: {
      fields: [field('number', 'Number', 'ORD-0012'), items(rows)],
      layout: [{ type: 'panel', attribute: 'items', name: 'Items', fields: ['number', 'items'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false }],
    },
    submitLabel: 'Update Order',
  });
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const rowReply = (rows: Record<string, unknown>, key = 'items') => ({ patches: {}, changed: {}, rows: { [key]: rows } });
const priced = (price: string) => ({ patches: { price_cents: { value: price } }, changed: { price_cents: price } });

const rowAt = (index: number) => screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-repeater-row'))[index] as HTMLElement;
const priceIn = (index: number) => within(rowAt(index)).getByLabelText<HTMLInputElement>('Price').value;

/** Every lookup the form sent, as JSON bodies. */
function bodies(fetch: MockInstance<typeof globalThis.fetch>): Record<string, unknown>[] {
  return fetch.mock.calls.filter(([url]) => typeof url === 'string' && (url.includes('field-dependencies') || url.includes('/action?'))).map(([, init]) => JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>);
}

/** A fetch whose lookups answer only when the test resolves them, in any order. */
function heldLookups() {
  const answers: ((response: Response) => void)[] = [];
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)));

  return { fetch, answers };
}

describe('a dependsOn inside a repeater row', () => {
  it("asks 300 ms after a Product pick about that row only and fills that row's Price", async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 1: priced('24.99') })));
    renderOrderForm();

    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');
    expect(bodies(fetch)).toHaveLength(0);

    await waitFor(() => {
      expect(priceIn(1)).toBe('24.99');
    });
    const [body] = bodies(fetch);
    expect(body?.rows).toEqual([{ field: 'items', index: 1, fields: ['price_cents'] }]);
    expect(body?.fields).toEqual([]);
    expect((body?.values as { items: { product_id: unknown }[] }).items[1]?.product_id).toBe('3');
    expect(priceIn(0)).toBe('5.00');
  });

  it("sends a Price the user typed as its row's path and never fills it from another row's answer", async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 0: priced('99.99'), 1: priced('24.99') })));
    renderOrderForm();

    fireEvent.change(within(rowAt(0)).getByLabelText('Price'), { target: { value: '9.50' } });
    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');

    await waitFor(() => {
      expect(priceIn(1)).toBe('24.99');
    });
    expect(new Set(bodies(fetch)[0]?.dirty as string[])).toEqual(new Set(['items', 'items.0.price_cents', 'items.1.product_id']));
    expect(priceIn(0)).toBe('9.50');
  });

  it('moves a typed path with its row, so it guards that row and no other', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 0: priced('24.99') })));
    renderOrderForm();

    fireEvent.change(within(rowAt(0)).getByLabelText('Price'), { target: { value: '9.50' } });
    fireEvent.click(within(rowAt(0)).getByRole('button', { name: 'Move down' }));
    await choose(within(rowAt(0)).getByLabelText('Product'), 'Pocket knife');

    await waitFor(() => {
      expect(priceIn(0)).toBe('24.99');
    });
    expect(new Set(bodies(fetch)[0]?.dirty as string[])).toEqual(new Set(['items', 'items.1.price_cents', 'items.0.product_id']));
    expect(priceIn(1)).toBe('9.50');
  });

  it("drops an answer for a row whose Product changed again before it came", async () => {
    const { fetch, answers } = heldLookups();
    renderOrderForm();

    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');
    await waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await choose(within(rowAt(1)).getByLabelText('Product'), 'Tote bag');
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });

    answers[0]?.(json(rowReply({ 1: priced('24.99') })));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(priceIn(1)).toBe('7.00');

    answers[1]?.(json(rowReply({ 1: priced('12.00') })));
    await waitFor(() => {
      expect(priceIn(1)).toBe('12.00');
    });
    expect(bodies(fetch)).toHaveLength(2);
  });

  it('drops an answer once the rows moved or one was removed, and a move asks nothing', async () => {
    const { fetch, answers } = heldLookups();
    // Products as the select writes them, so row 1's equals the one picked in row 2.
    renderOrderForm('update', twoRows().map((row) => ({ ...row, product_id: String(row.product_id) })));

    // Row 2 takes row 1's product, then moves up: the row now at index 1 has the product asked
    // about, but it is row 1, whose saved Price the answer must not replace.
    await choose(within(rowAt(1)).getByLabelText('Product'), 'Desk lamp');
    await waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    fireEvent.click(within(rowAt(1)).getByRole('button', { name: 'Move up' }));
    answers[0]?.(json(rowReply({ 1: priced('19.00') })));
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(priceIn(0)).toBe('7.00');
    expect(priceIn(1)).toBe('5.00');
    expect(bodies(fetch)).toHaveLength(1);

    await choose(within(rowAt(1)).getByLabelText('Product'), 'Tote bag');
    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    fireEvent.click(within(rowAt(0)).getByRole('button', { name: 'Remove' }));
    answers[1]?.(json(rowReply({ 1: priced('12.00') })));
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-repeater-row'))).toHaveLength(1);
    expect(priceIn(0)).toBe('5.00');
  });

  it("still fills row 2's Price when its Quantity is typed in the wait after the Product pick", async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 1: priced('24.99') })));
    renderOrderForm();

    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');
    expect(bodies(fetch)).toHaveLength(0);
    fireEvent.change(within(rowAt(1)).getByLabelText('Quantity'), { target: { value: '3' } });

    await waitFor(() => {
      expect(priceIn(1)).toBe('24.99');
    });
    expect(bodies(fetch)).toHaveLength(1);
    expect(bodies(fetch)[0]?.rows).toEqual([{ field: 'items', index: 1, fields: ['price_cents'] }]);
  });

  it('asks once about every row changed in the same wait and fills each', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 0: priced('18.00'), 1: priced('24.99') })));
    // Price follows Quantity here, a text input the test can change in both rows at once.
    const byQuantity = ((items([]) as Record<string, unknown>).fields as Record<string, unknown>[]).map((sub) => (sub.key === 'price_cents' ? { ...sub, dependsOn: ['quantity'] } : sub));
    renderPage('Resources/Form', {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', abilities: { create: true } },
      mode: 'update',
      id: 12,
      title: 'Update Order',
      breadcrumbs: [],
      form: {
        fields: [items(twoRows(), { fields: byQuantity })],
        layout: [{ type: 'panel', attribute: 'items', name: 'Items', fields: ['items'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false }],
      },
      submitLabel: 'Update Order',
    });

    fireEvent.change(within(rowAt(0)).getByLabelText('Quantity'), { target: { value: '4' } });
    fireEvent.change(within(rowAt(1)).getByLabelText('Quantity'), { target: { value: '5' } });

    await waitFor(() => {
      expect(priceIn(1)).toBe('24.99');
    });
    expect(priceIn(0)).toBe('18.00');
    expect(bodies(fetch)).toHaveLength(1);
    expect(bodies(fetch)[0]?.rows).toEqual([
      { field: 'items', index: 0, fields: ['price_cents'] },
      { field: 'items', index: 1, fields: ['price_cents'] },
    ]);
  });

  it('asks nothing for a row picked and then moved in the same wait', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 1: priced('24.99') })));
    renderOrderForm();

    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');
    fireEvent.click(within(rowAt(1)).getByRole('button', { name: 'Move up' }));
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(bodies(fetch)).toHaveLength(0);
    expect(priceIn(0)).toBe('7.00');
    expect(priceIn(1)).toBe('5.00');
  });

  it('keeps a second Product picked while the search shows the row\'s first product and hides the one it held', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 0: priced('24.99') })));
    renderOrderForm();
    await choose(within(rowAt(0)).getByLabelText('Product'), 'Tote bag');

    // "p" matches Desk lamp, the product row 1 opened with, and Pocket knife, but not Tote bag.
    fireEvent.change(within(rowAt(0)).getByRole('searchbox', { name: 'Search' }), { target: { value: 'p' } });
    await choose(within(rowAt(0)).getByLabelText('Product'), 'Pocket knife');

    await waitFor(() => {
      expect(bodies(fetch)).toHaveLength(1);
    });
    expect((bodies(fetch)[0]?.values as { items: { product_id: unknown }[] }).items[0]?.product_id).toBe('3');
    expect(within(rowAt(0)).getByLabelText('Product').textContent).toContain('Pocket knife');
  });

  it("shows row 2's Price as 24.99 on the New order form once its Product is picked, and row 1's as it was", async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(rowReply({ 1: priced('24.99') })));
    renderOrderForm('create');
    const rows = screen.getAllByRole('listitem').filter((item) => item.hasAttribute('data-repeater-row'));

    expect(rows).toHaveLength(2);
    expect(within(rowAt(0)).getByLabelText('Product').textContent).toContain('Desk lamp');
    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');

    await waitFor(() => {
      expect(within(rowAt(1)).getByLabelText<HTMLInputElement>('Price').value).toBe('24.99');
    });
    expect(within(rowAt(0)).getByLabelText<HTMLInputElement>('Price').value).toBe('5.00');
  });
});

const priceMeta: ActionMeta = {
  uriKey: 'price-lines',
  name: 'Price lines',
  icon: null,
  description: null,
  group: null,
  destructive: false,
  standalone: false,
  sole: false,
  pinned: false,
  withoutConfirmation: false,
  confirmText: null,
  confirmButtonText: 'Run Action',
  cancelButtonText: 'Cancel',
  size: '2xl',
  style: 'window',
  asBlob: false,
  showOnIndex: true,
  showOnDetail: true,
  showOnTableRow: false,
};

/** Opens Price lines on the first order with this form; every PATCH answers row 2's Price as 24.99. */
async function openPriceLines(rows: unknown[]) {
  const form = { fields: [field('reason', 'Reason', ''), items(rows, { key: 'items' })], confirmText: null };
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : '';

    if (url.includes('/form?')) {
      return Promise.resolve(json(form));
    }

    return Promise.resolve(init?.method === 'PATCH' ? json(rowReply({ 1: priced('24.99') })) : json({}));
  });
  const table = indexTable('orders');
  const tableRows = table.rows.map((row) => ({ ...row, actions: ['price-lines'] }));
  renderPage(
    'Resources/Index',
    {
      resource: {
        uriKey: 'orders',
        label: 'Orders',
        singularLabel: 'Order',
        perPageOptions: [25],
        searchable: false,
        abilities: { create: false },
        definition: { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false },
      },
      table: { ...table, sortKeys: [], rows: tableRows },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count: { value: tableRows.length, exact: true, capped: false, estimated: false },
      actions: { actions: [priceMeta], pivotActions: [], counts: { standalone: 0, sole: 0, resource: 1 } },
    },
    { url: '/lathe/resources/orders' },
  );
  const [, body] = screen.getAllByRole('rowgroup');
  fireEvent.click(within(body as HTMLElement).getAllByRole('checkbox')[0] as HTMLElement);
  fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Actions' })).getByRole('menuitem', { name: 'Price lines' }));
  await within(await screen.findByRole('dialog')).findByText('Reason');

  return fetch;
}

const patches = (fetch: MockInstance<typeof globalThis.fetch>) => fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH');

describe('a dependsOn inside a repeater row of an action form', () => {
  it('sends the row through PATCH /action and fills only that row', async () => {
    const fetch = await openPriceLines(twoRows());

    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');

    await waitFor(() => {
      expect(priceIn(1)).toBe('24.99');
    });
    const sent = patches(fetch)[0];
    expect(sent?.[0]).toContain('/action?action=price-lines&field=');
    const lookup = JSON.parse(typeof sent?.[1]?.body === 'string' ? sent[1].body : '{}') as Record<string, unknown>;
    expect(lookup.rows).toEqual([{ field: 'items', index: 1, fields: ['price_cents'] }]);
    expect(lookup.fields).toEqual([]);
    expect(priceIn(0)).toBe('5.00');
  });

  it("takes a second Product picked in a row that started empty while its search hides the first, and asks with it", async () => {
    const fetch = await openPriceLines([twoRows()[0], { product_id: null, quantity: 2, price_cents: null, _key: 12 }]);
    await choose(within(rowAt(1)).getByLabelText('Product'), 'Tote bag');
    await waitFor(() => {
      expect(patches(fetch)).toHaveLength(1);
    });

    fireEvent.change(within(rowAt(1)).getByRole('searchbox', { name: 'Search' }), { target: { value: 'Pock' } });
    await choose(within(rowAt(1)).getByLabelText('Product'), 'Pocket knife');

    await waitFor(() => {
      expect(patches(fetch)).toHaveLength(2);
    });
    const [, init] = patches(fetch)[1] ?? [];
    const lookup = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as { values: { items: { product_id: unknown }[] } };
    expect(lookup.values.items[1]?.product_id).toBe('3');
    expect(within(rowAt(1)).getByLabelText('Product').textContent).toContain('Pocket knife');
    await waitFor(() => {
      expect(priceIn(1)).toBe('24.99');
    });
  });
});
