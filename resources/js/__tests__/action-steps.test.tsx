import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionMeta } from '../actions/types';
import { indexTable, renderPage } from './support';

// The id of the first row the workbench's Orders list sends.
const firstId = indexTable('orders').rows[0]?.id;

// A run reloads the rows through Inertia; no test here may send that request for real.
beforeEach(() => {
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  __panel.toasts.set([]);
});

function meta(uriKey: string, name: string): ActionMeta {
  return {
    uriKey,
    name,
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
}

function renderOrders(list: ActionMeta[]) {
  // The workbench's Orders rows, each offering the actions under test.
  const table = indexTable('orders');
  const rows = table.rows.map((row) => ({ ...row, actions: list.map((action) => action.uriKey) }));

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
      table: { ...table, sortKeys: [], rows },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count: { value: rows.length, exact: true, capped: false, estimated: false },
      actions: { actions: list, pivotActions: [], counts: { standalone: 0, sole: 0, resource: list.length } },
    },
    { url: '/lathe/resources/orders' },
  );
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const passed = () => new Response(null, { status: 204 });
const ran = { result: { message: 'Shipped.', level: 'success', effect: null }, permitted: 1, skipped: 0, failed: 0, errors: [] };

function field(attribute: string, label: string, value: unknown, extra: Record<string, unknown> = {}) {
  return { key: attribute, attribute, label, component: 'text-field', value, stacked: false, compact: false, help: null, required: true, ...extra };
}

// Ship with tracking, as the workbench declares it: Carrier, then Dates. The carrier and the
// dates come filled, so a test types only the tracking number.
const shipForm = {
  fields: [
    field('carrier', 'Carrier', 'ups', { component: 'select-field', options: [{ value: 'ups', label: 'UPS' }, { value: 'dhl', label: 'DHL' }, { value: 'fedex', label: 'FedEx' }] }),
    field('tracking_number', 'Tracking number', null),
    field('shipped_on', 'Shipped on', '2026-12-12', { component: 'date-field' }),
    field('delivery_by', 'Delivery by', '2026-12-15', { component: 'date-field', required: false }),
  ],
  steps: [
    { label: 'Carrier', fields: ['carrier', 'tracking_number'] },
    { label: 'Dates', fields: ['shipped_on', 'delivery_by'] },
  ],
  confirmText: null,
};

const formUrl = `/lathe/api/resources/orders/actions/ship-with-tracking/form?count=1&resourceId=${String(firstId)}`;
const checkUrl = '/lathe/api/resources/orders/action/check';
const runUrl = '/lathe/api/resources/orders/action';
const trackingRequired = { message: 'Invalid', errors: { tracking_number: ['The tracking number field is required.'] } };

async function openShip() {
  renderOrders([meta('ship-with-tracking', 'Ship with tracking')]);
  const [, body] = screen.getAllByRole('rowgroup');
  fireEvent.click(within(body as HTMLElement).getAllByRole('checkbox')[0] as HTMLElement);
  fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
  fireEvent.click(within(await screen.findByRole('menu', { name: 'Actions' })).getByRole('menuitem', { name: 'Ship with tracking' }));
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByText('Tracking number');

  return dialog;
}

function steps(dialog: HTMLElement) {
  const items = within(within(dialog).getByRole('list', { name: 'Steps' })).getAllByRole('listitem');

  return items.map((item) => `${item.textContent}${item.getAttribute('aria-current') === 'step' ? ' (current)' : ''}`);
}

function body(init: RequestInit | undefined): unknown {
  return JSON.parse(init?.body as string);
}

describe('a stepped action form', () => {
  it('opens on Carrier, step 1 of 2, with only the Carrier fields', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(shipForm));
    const dialog = await openShip();

    expect(steps(dialog)).toEqual(['Carrier (current)', 'Dates']);
    expect(within(dialog).getByText('Carrier', { selector: 'label' })).toBeTruthy();
    expect(within(dialog).queryByText('Shipped on')).toBeNull();
    expect(within(dialog).queryByText('Delivery by')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Run Action' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('checks step 0 on Next, shows the 422 under Tracking number and stays', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(shipForm)).mockResolvedValueOnce(json(trackingRequired, 422));
    const dialog = await openShip();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));

    expect(await within(dialog).findByText('The tracking number field is required.')).toBeTruthy();
    expect(steps(dialog)).toEqual(['Carrier (current)', 'Dates']);
    // The focus lands on the field to fix, as the record form's failed save puts it.
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Tracking number'));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([formUrl, checkUrl]);
    const sent = body(fetch.mock.calls[1]?.[1]) as { fields: unknown };
    expect(sent).toMatchObject({ action: 'ship-with-tracking', selection: { mode: 'ids', ids: [firstId] }, step: 0 });
    expect(sent.fields).toEqual({ carrier: 'ups', tracking_number: null, shipped_on: '2026-12-12', delivery_by: '2026-12-15' });
  });

  it('moves to Dates on a 204, focuses its first field, and Back keeps the values', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(shipForm)).mockResolvedValueOnce(passed());
    const dialog = await openShip();
    fireEvent.change(within(dialog).getByLabelText('Tracking number'), { target: { value: '1Z999' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));

    await waitFor(() => {
      expect(steps(dialog)).toEqual(['Carrier', 'Dates (current)']);
    });
    expect(within(dialog).queryByText('Tracking number')).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Shipped on'));

    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));

    expect(steps(dialog)).toEqual(['Carrier (current)', 'Dates']);
    expect(within(dialog).getByLabelText<HTMLInputElement>('Tracking number').value).toBe('1Z999');
    expect(within(dialog).getByRole('combobox').textContent).toBe('UPS');
  });

  it('runs once on Dates with all four values', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(shipForm)).mockResolvedValueOnce(passed()).mockResolvedValueOnce(json(ran));
    const dialog = await openShip();
    fireEvent.change(within(dialog).getByLabelText('Tracking number'), { target: { value: '1Z999' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run Action' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([formUrl, checkUrl, runUrl]);
    const sent = body(fetch.mock.calls[2]?.[1]) as { fields: unknown };
    expect(sent).toMatchObject({ action: 'ship-with-tracking' });
    expect(sent.fields).toEqual({ carrier: 'ups', tracking_number: '1Z999', shipped_on: '2026-12-12', delivery_by: '2026-12-15' });
  });

  it('moves on, and never runs, on Enter in the last field of step 1', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(shipForm)).mockResolvedValueOnce(passed());
    const dialog = await openShip();
    const tracking = within(dialog).getByLabelText('Tracking number');
    fireEvent.change(tracking, { target: { value: '1Z999' } });

    // jsdom does not submit a form on a key press, so the test sends the submit Enter makes.
    fireEvent.submit(tracking.closest('form') as HTMLFormElement);

    await waitFor(() => {
      expect(steps(dialog)).toEqual(['Carrier', 'Dates (current)']);
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([formUrl, checkUrl]);
    expect(body(fetch.mock.calls[1]?.[1])).toMatchObject({ step: 0 });
  });

  it('opens Carrier again when the run answers 422 for tracking_number', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json(shipForm)).mockResolvedValueOnce(passed()).mockResolvedValueOnce(json(trackingRequired, 422));
    const dialog = await openShip();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Run Action' }));

    expect(await within(dialog).findByText('The tracking number field is required.')).toBeTruthy();
    expect(steps(dialog)).toEqual(['Carrier (current)', 'Dates']);
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Tracking number'));
  });

  it('draws no step bar for a plain form and runs on Enter', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ fields: [field('note', 'Note', 'Fragile')], confirmText: null }))
      .mockResolvedValueOnce(json(ran));
    renderOrders([meta('add-note', 'Add note')]);
    const [, rowsBody] = screen.getAllByRole('rowgroup');
    fireEvent.click(within(rowsBody as HTMLElement).getAllByRole('checkbox')[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));
    fireEvent.click(within(await screen.findByRole('menu', { name: 'Actions' })).getByRole('menuitem', { name: 'Add note' }));
    const dialog = await screen.findByRole('dialog');
    const note = await within(dialog).findByLabelText('Note');

    expect(within(dialog).queryByRole('list', { name: 'Steps' })).toBeNull();
    fireEvent.submit(note.closest('form') as HTMLFormElement);

    await waitFor(() => {
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([`/lathe/api/resources/orders/actions/add-note/form?count=1&resourceId=${String(firstId)}`, runUrl]);
    });
  });
});
