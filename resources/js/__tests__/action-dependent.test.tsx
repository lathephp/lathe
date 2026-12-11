import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { ActionMeta } from '../actions/types';
import { renderPage } from './support';

beforeEach(() => {
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  __panel.toasts.set([]);
});

const shipMeta: ActionMeta = {
  uriKey: 'ship-with-tracking',
  name: 'Ship with tracking',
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

function renderOrders() {
  const rows = [1, 2].map((id) => ({ id, title: `ORD-${String(id)}`, cells: { number: { value: `ORD-${String(id)}`, display: `ORD-${String(id)}` } }, abilities: { view: true }, actions: ['ship-with-tracking'] }));

  return renderPage(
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
      table: { columns: [{ key: 'number', label: 'Number', component: 'text', sortable: false, sortKey: 'number' }], sortKeys: [], rows, rowKey: 'id' },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count: { value: rows.length, exact: true, capped: false, estimated: false },
      actions: { actions: [shipMeta], pivotActions: [], counts: { standalone: 0, sole: 0, resource: 1 } },
    },
    { url: '/lathe/resources/orders' },
  );
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function field(attribute: string, label: string, value: unknown, extra: Record<string, unknown> = {}) {
  return { key: attribute, attribute, label, component: 'text-field', value, stacked: false, compact: false, help: null, required: true, ...extra };
}

function shipForm(min: string | null = null) {
  return {
    fields: [
      field('tracking_number', 'Tracking number', 'T1'),
      field('shipped_on', 'Shipped on', '2026-12-05', { component: 'date-field' }),
      field('delivery_by', 'Delivery by', '2026-12-15', { component: 'date-field', required: false, dependsOn: ['shipped_on'], min }),
    ],
    steps: [
      { label: 'Carrier', fields: ['tracking_number'] },
      { label: 'Dates', fields: ['shipped_on', 'delivery_by'] },
    ],
    confirmText: null,
  };
}

/** Opens Ship with tracking on its Dates step; each lookup answers with the next of `replies`. */
async function openDates(form: unknown, replies: unknown[]) {
  const answers = [...replies];
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : '';

    if (url.includes('/form?')) {
      return Promise.resolve(json(form));
    }

    if (url.endsWith('/action/check')) {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    return Promise.resolve(init?.method === 'PATCH' ? json(answers.shift() ?? { patches: {}, changed: {} }) : json({}));
  });

  renderOrders();
  const [, body] = screen.getAllByRole('rowgroup');
  fireEvent.click(within(body as HTMLElement).getAllByRole('checkbox')[0] as HTMLElement);
  fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Actions' })).getByRole('menuitem', { name: 'Ship with tracking' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText('Tracking number');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
  await within(dialog).findByLabelText('Shipped on');

  return { dialog, fetch };
}

const reply = (patch: Record<string, unknown>) => ({ patches: { delivery_by: patch }, changed: {} });
const lookups = (fetch: MockInstance<typeof globalThis.fetch>) => fetch.mock.calls.filter(([, init]) => init?.method === 'PATCH');

/** Types a day into Shipped on, as a user does: the text, then leaving the box. */
function shipOn(dialog: HTMLElement, day: string) {
  const input = within(dialog).getByLabelText('Shipped on');
  fireEvent.change(input, { target: { value: day } });
  fireEvent.blur(input);
}

/** Which of these December days the Delivery by calendar disables, opening it if it is shut. */
function disabled(dialog: HTMLElement, days: number[]) {
  // The orders table is a grid too, so the calendar is the last one.
  if (screen.getAllByRole('grid').length < 2) {
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Open calendar' })[1] as HTMLElement);
  }

  const grid = within(screen.getAllByRole('grid').at(-1) as HTMLElement);

  return days.filter((day) => grid.getByRole('button', { name: new RegExp(`December ${String(day)}\\w\\w, 2026`) }).hasAttribute('disabled'));
}

describe('an action form with dependent fields', () => {
  it('asks the server when Shipped on changes and moves the Delivery by bound with each answer', async () => {
    const { dialog, fetch } = await openDates(shipForm(), [reply({ min: '2026-12-10' }), reply({ min: '2026-12-12' })]);
    expect(disabled(dialog, [9, 10, 11, 12])).toEqual([]);

    shipOn(dialog, '2026-12-10');

    await waitFor(() => {
      expect(disabled(dialog, [9, 10, 11, 12])).toEqual([9]);
    });
    const [url, init] = lookups(fetch)[0] ?? [];
    expect(url).toBe('/lathe/api/resources/orders/action?action=ship-with-tracking&field=shipped_on');
    expect(JSON.parse(init?.body as string)).toEqual({ values: { tracking_number: 'T1', shipped_on: '2026-12-10', delivery_by: '2026-12-15' }, dirty: ['shipped_on'] });

    shipOn(dialog, '2026-12-12');

    await waitFor(() => {
      expect(disabled(dialog, [9, 10, 11, 12])).toEqual([9, 10, 11]);
    });
    expect(lookups(fetch)).toHaveLength(2);
  });

  it('shows the bound the form opens with, before any change', async () => {
    const { dialog, fetch } = await openDates(shipForm('2026-12-10'), []);

    expect(disabled(dialog, [9, 10, 11])).toEqual([9]);
    expect(lookups(fetch)).toHaveLength(0);
  });

  it('lifts the bound when a patch says min null', async () => {
    const { dialog } = await openDates(shipForm('2026-12-10'), [reply({ min: null })]);
    expect(disabled(dialog, [9, 10])).toEqual([9]);

    shipOn(dialog, '2026-12-11');

    await waitFor(() => {
      expect(disabled(dialog, [9, 10])).toEqual([]);
    });
  });
});
