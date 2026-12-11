import { __panel } from '@lathephp/core';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { router } from '@inertiajs/react';
import { cellOf, editCell, fakeInertiaServer, pick, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

const status = { key: 'status', attribute: 'status', label: 'Status', component: 'select-field', sortable: false, sortKey: 'status', inline: true, options: [{ value: 'pending', label: 'pending' }, { value: 'shipped', label: 'shipped' }] };
const name = { key: 'name', attribute: 'name', label: 'Name', component: 'text-field', sortable: false, sortKey: 'name', inline: true };
const active = { key: 'active', attribute: 'active', label: 'Active', component: 'boolean-field', sortable: false, sortKey: 'active', inline: true, asCheckbox: false, trueValue: true };
const vip = { ...active, key: 'vip', attribute: 'vip', label: 'VIP', asCheckbox: true };

function renderRows(update = true) {
  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table: {
        columns: [status, name, active, vip],
        rows: [
          {
            id: 12,
            title: 'ORD-00012',
            cells: { status: { value: 'pending', display: 'pending' }, name: { value: 'Ann', display: 'Ann' }, active: { value: false, display: 'No' }, vip: { value: false, display: 'No' } },
            abilities: { view: true, update },
            updatedAt: '2026-10-14T09:00:00.000Z',
          },
        ],
        rowKey: 'id',
        sortKeys: [],
      },
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: 1, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders' },
  );
}

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

function bodies(fetch: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return fetch.mock.calls.map((call) => {
    const init = call[1] as RequestInit | undefined;

    return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<string, unknown>;
  });
}

describe('inline cells', () => {
  it('saves a select on choice, sends the row token and shows the fresh row', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      reply(200, { field: 'status', fields: { status: { value: 'shipped', display: 'shipped' }, name: { value: 'Ann', display: 'Ann' } }, updatedAt: '2026-10-14T09:00:02.000Z' }),
    );
    renderRows();

    await editCell('Status');
    await pick('shipped');

    await waitFor(() => {
      expect(cellOf('Status').textContent).toBe('shipped');
    });
    expect(fetch.mock.calls[0]?.[0]).toBe('/lathe/api/resources/orders/12/field/status');
    expect(bodies(fetch)[0]).toEqual({ value: 'shipped', _updated_at: '2026-10-14T09:00:00.000Z' });
  });

  it('sends a path key encoded in the save URL', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200, { field: 'details->vat', fields: { 'details->vat': { value: 'GB2', display: 'GB2' } }, updatedAt: '2026-10-14T09:00:02.000Z' }));
    const vat = { ...name, key: 'details->vat', attribute: 'details->vat', label: 'VAT number' };
    renderPage(
      'Resources/Index',
      {
        resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
        table: {
          columns: [vat],
          rows: [{ id: 3, title: 'Ada', cells: { 'details->vat': { value: 'GB1', display: 'GB1' } }, abilities: { view: true, update: true }, updatedAt: '2026-10-14T09:00:00.000Z' }],
          rowKey: 'id',
          sortKeys: [],
        },
        state: { page: 1, perPage: 25, hasMorePages: false },
        count: { value: 1, exact: true, capped: false, estimated: false },
      },
      { url: '/lathe/resources/customers' },
    );

    await editCell('VAT number');
    fireEvent.change(await screen.findByRole('textbox', { name: 'VAT number' }), { target: { value: 'GB2' } });
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'VAT number' }), { key: 'Enter' });

    await waitFor(() => {
      expect(fetch.mock.calls[0]?.[0]).toBe('/lathe/api/resources/customers/3/field/details-%3Evat');
    });
  });

  it('saves text on Enter, cancels on Escape, and keeps a refused value open with the server\'s message', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply(200, { field: 'name', fields: { name: { value: 'Ann Lee', display: 'Ann Lee' } }, updatedAt: '2026-10-14T09:00:02.000Z' }))
      .mockResolvedValueOnce(reply(422, { message: 'The name field is required.', errors: { name: ['The name field is required.'] } }));
    renderRows();

    await editCell('Name');
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Name' }), { key: 'Escape' });
    expect(fetch).not.toHaveBeenCalled();

    await editCell('Name');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Ann Lee' } });
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Name' }), { key: 'Enter' });
    expect(await screen.findByText('Ann Lee')).toBeDefined();
    // The cell shows the value while it saves and takes no edit until the reply.
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    await editCell('Name');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: '' } });
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Name' }), { key: 'Enter' });

    expect((await screen.findByRole('alert')).textContent).toBe('The name field is required.');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getByRole('alert').getAttribute('data-slot')).toBe('field-error');
    // The typed value stays in the editor for fixing, marked invalid, and the cursor with it.
    const refused = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' });
    expect(refused.value).toBe('');
    expect(refused.getAttribute('aria-invalid')).toBe('true');
    expect(refused.closest('td')).toBe(cellOf('Name'));
    expect(bodies(fetch)[1]?._updated_at).toBe('2026-10-14T09:00:02.000Z');
  });

  it('keeps a text cell open with its text on an Enter that confirms an IME composition', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(200, { field: 'name', fields: { name: { value: 'Ann Lee', display: 'Ann Lee' } }, updatedAt: '2026-10-14T09:00:02.000Z' }));
    renderRows();

    await editCell('Name');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' });
    fireEvent.change(input, { target: { value: 'Ann Le' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });

    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value).toBe('Ann Le');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('brings a refused select back closed with its old value, and Escape leaves that value', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(422, { message: 'Refused.', errors: { status: ['Support may not cancel an order.'] } }));
    renderRows();

    await editCell('Status');
    await pick('shipped');

    expect((await screen.findByRole('alert')).textContent).toBe('Support may not cancel an order.');
    const trigger = await screen.findByRole('combobox', { name: 'Status' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger.textContent).toBe('pending');
    expect(trigger.getAttribute('aria-invalid')).toBe('true');
    expect(trigger.getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    // The message hangs below the cell. A stuck cell is a stacking context at the rows' layer, so
    // the next row's stuck cell would paint over it: the cell holding a message rises above them.
    expect(screen.getByRole('alert').closest('[data-inline-error]')).not.toBeNull();
    expect(cellOf('Status').className.split(' ')).toContain('has-[[data-inline-error]]:z-[2]');
    // Below the last row the table's scrolling box ends and would clip it, so there it opens above.
    expect(screen.getByRole('alert').closest('[data-inline-error]')?.className.split(' ')).toEqual(expect.arrayContaining(['in-[tr:last-child]:top-auto', 'in-[tr:last-child]:bottom-full']));

    fireEvent.keyDown(trigger, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull();
    expect(cellOf('Status').textContent).toBe('pending');
    expect(document.activeElement).toBe(cellOf('Status'));
  });

  it('reopens a refused text cell holding the refused text', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(422, { message: 'Too odd.', errors: { name: ['That name is taken.'] } }));
    renderRows();

    await editCell('Name');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Bob' } });
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Name' }), { key: 'Enter' });

    expect((await screen.findByRole('alert')).textContent).toBe('That name is taken.');
    expect((await screen.findByRole<HTMLInputElement>('textbox', { name: 'Name' })).value).toBe('Bob');
  });

  it('flips a boolean at once from Enter, and keeps one request in flight', async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetch = vi.spyOn(globalThis, 'fetch').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderRows();

    // Values show until an edit, a checkbox column included.
    expect(screen.queryByRole('checkbox', { name: 'VIP' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Active' })).toBeNull();
    await editCell('Active');
    await editCell('Active');

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(bodies(fetch)[0]?.value).toBe(true);
    await act(async () => {
      answer(reply(200, { field: 'active', fields: { active: { value: true, display: 'Yes' } }, updatedAt: null }));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(cellOf('Active').textContent).toBe('Yes');
    });
  });

  it('reverts a 5xx and toasts', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(500, { message: 'Server Error' }));
    renderRows();

    await editCell('Status');
    await pick('shipped');

    await waitFor(() => {
      expect(__panel.toasts.get().map((toast) => toast.message)).toContain('Something went wrong. Please try again.');
    });
    expect(cellOf('Status').textContent).toBe('pending');
  });

  it('saves three cells of a row in turn, each sending the token the one before got back', async () => {
    const answers: ((response: Response) => void)[] = [];
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)));
    renderRows();

    await editCell('Active');
    await editCell('VIP');
    await editCell('Status');
    await pick('shipped');
    // The second and third wait for the first's reply.
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    answers[0]?.(reply(200, { fields: { active: { value: true, display: 'Yes' } }, updatedAt: '2026-10-14T09:00:01.000Z' }));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    answers[1]?.(reply(200, { fields: { vip: { value: true, display: 'Yes' } }, updatedAt: '2026-10-14T09:00:02.000Z' }));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(3);
    });
    answers[2]?.(reply(200, { fields: { status: { value: 'shipped', display: 'shipped' } }, updatedAt: '2026-10-14T09:00:03.000Z' }));

    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });
    expect(bodies(fetch).map((body) => body._updated_at)).toEqual(['2026-10-14T09:00:00.000Z', '2026-10-14T09:00:01.000Z', '2026-10-14T09:00:02.000Z']);
    expect(screen.queryByText('This record has changed')).toBeNull();
    expect(cellOf('Status').textContent).toBe('shipped');
  });

  it('undoes each of two queued edits back to its own cell\'s old value', async () => {
    __panel.toasts.set([]);
    const answers: ((response: Response) => void)[] = [];
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>((resolve) => answers.push(resolve)));
    renderRows();

    await editCell('Active');
    await editCell('VIP');
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    answers[0]?.(reply(200, { fields: { active: { value: true, display: 'Yes' } }, updatedAt: '2026-10-14T09:00:01.000Z' }));
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    answers[1]?.(reply(200, { fields: { vip: { value: true, display: 'Yes' } }, updatedAt: '2026-10-14T09:00:02.000Z' }));
    await waitFor(() => {
      expect(__panel.toasts.get().filter((toast) => toast.action?.label === 'Undo')).toHaveLength(2);
    });
    const [activeToast, vipToast] = __panel.toasts.get().filter((toast) => toast.action?.label === 'Undo');

    act(() => {
      activeToast?.action?.onClick();
    });
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(3);
    });
    answers[2]?.(reply(200, { fields: { active: { value: false, display: 'No' } }, updatedAt: '2026-10-14T09:00:03.000Z' }));
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });
    act(() => {
      vipToast?.action?.onClick();
    });
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(4);
    });
    answers[3]?.(reply(200, { fields: { vip: { value: false, display: 'No' } }, updatedAt: '2026-10-14T09:00:04.000Z' }));

    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });
    expect(fetch.mock.calls.map((call) => call[0])).toEqual([
      '/lathe/api/resources/orders/12/field/active',
      '/lathe/api/resources/orders/12/field/vip',
      '/lathe/api/resources/orders/12/field/active',
      '/lathe/api/resources/orders/12/field/vip',
    ]);
    expect(bodies(fetch).slice(2)).toEqual([
      { value: false, _updated_at: '2026-10-14T09:00:02.000Z' },
      { value: false, _updated_at: '2026-10-14T09:00:03.000Z' },
    ]);
  });

  it('still opens the conflict dialog when someone else saved the row between two edits', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply(200, { fields: { active: { value: true, display: 'Yes' } }, updatedAt: '2026-10-14T09:00:01.000Z' }))
      .mockResolvedValueOnce(reply(409, { error: 'conflict', message: 'Changed.', updatedAt: '2026-10-14T09:00:09.000Z', fields: { vip: { value: true, display: 'Yes' } } }));
    renderRows();

    await editCell('Active');
    await editCell('VIP');

    expect(await screen.findByText('This record has changed')).toBeTruthy();
  });

  it('refreshes the row from a 409 and sends its new token next time', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(reply(409, { error: 'conflict', message: 'Changed.', updatedAt: '2026-10-14T09:00:05.000Z', fields: { status: { value: 'shipped', display: 'shipped' } } }))
      .mockResolvedValueOnce(reply(200, { field: 'status', fields: { status: { value: 'pending', display: 'pending' } }, updatedAt: '2026-10-14T09:00:06.000Z' }));
    renderRows();

    await editCell('Status');
    await pick('shipped');
    await waitFor(() => {
      expect(cellOf('Status').textContent).toBe('shipped');
    });

    await editCell('Status');
    await pick('pending');
    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    expect(bodies(fetch)[1]?._updated_at).toBe('2026-10-14T09:00:05.000Z');
  });

  it('shows plain cells to a user who may not update the row, and Enter opens the record', async () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
    renderRows(false);

    await editCell('Status');

    expect(visit.mock.calls[0]?.[0]).toBe('/lathe/resources/orders/12');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(cellOf('Status').querySelector('[data-inline-cell]')).toBeNull();
    expect(screen.getByText('pending')).toBeDefined();
  });

  it('shows the cells a later reload brings over the cells an inline save sent back', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(200, { field: 'name', fields: { name: { value: 'Ann Lee', display: 'Ann Lee' } }, updatedAt: '2026-10-14T09:00:02.000Z' }));
    const requests = fakeInertiaServer();
    renderRows();
    window.history.replaceState(null, '', '/lathe/resources/orders');

    await editCell('Name');
    fireEvent.change(await screen.findByRole('textbox', { name: 'Name' }), { target: { value: 'Ann Lee' } });
    fireEvent.keyDown(await screen.findByRole('textbox', { name: 'Name' }), { key: 'Enter' });
    expect(await screen.findByText('Ann Lee')).toBeDefined();
    // The cell shows the value while it saves and takes no edit until the reply.
    await waitFor(() => {
      expect(screen.queryByText('Saving…')).toBeNull();
    });

    // A queued run renamed the row since, and the index reloads its rows.
    router.reload({ only: ['table'] });
    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    await act(async () => {
      requests[0]?.respond(200, {
        component: 'Resources/Index',
        url: '/lathe/resources/orders',
        props: {
          table: {
            columns: [status, name, active, vip],
            rows: [
              {
                id: 12,
                title: 'ORD-00012',
                cells: { status: { value: 'shipped', display: 'shipped' }, name: { value: 'Ann Lee-Park', display: 'Ann Lee-Park' }, active: { value: false, display: 'No' }, vip: { value: false, display: 'No' } },
                abilities: { view: true, update: true },
                updatedAt: '2026-10-14T09:05:00.000Z',
              },
            ],
            rowKey: 'id',
            sortKeys: [],
          },
        },
      });
      await Promise.resolve();
    });

    expect(await screen.findByText('Ann Lee-Park')).toBeDefined();
  });
});
