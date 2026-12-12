import { router } from '@inertiajs/react';
import { __panel, actionModal, type ActionModalProps } from '@lathephp/core';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionMeta } from '../actions/types';
import { registerField } from '../fields/registry';
import { renderPage } from './support';

// A run reloads the rows through Inertia; no test here may send that request for real.
beforeEach(() => {
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  __panel.toasts.set([]);
});

function meta(uriKey: string, name: string, extra: Partial<ActionMeta> = {}): ActionMeta {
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
    ...extra,
  };
}

const actions = [
  meta('send-report', 'Send Report', { standalone: true, withoutConfirmation: true }),
  meta('export', 'Export', { description: 'Download the rows' }),
  meta('mark-shipped', 'Mark Shipped', { group: 'Fulfilment', confirmText: 'Mark :count orders as shipped?' }),
  meta('hold-order', 'Hold order', { group: 'Fulfilment', sole: true }),
  meta('cancel-order', 'Cancel Order', { destructive: true }),
];

function rows(count: number, flags = ['export', 'mark-shipped', 'hold-order', 'cancel-order']) {
  return Array.from({ length: count }, (_, index) => {
    const number = `ORD-${String(index + 1).padStart(5, '0')}`;

    return { id: index + 1, title: number, cells: { number: { value: number, display: number } }, abilities: { view: true }, actions: flags };
  });
}

function renderOrders(list = actions, pageRows = rows(3), count = { value: pageRows.length, exact: true, capped: false, estimated: false }) {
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
      table: { columns: [{ key: 'number', label: 'Number', component: 'text', sortable: false, sortKey: 'number' }], sortKeys: [], rows: pageRows, rowKey: 'id' },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count,
      actions: { actions: list, pivotActions: [], counts: { standalone: 1, sole: 1, resource: 3 } },
    },
    { url: '/lathe/resources/orders' },
  );
}

function tick(...ids: number[]) {
  const [, body] = screen.getAllByRole('rowgroup');
  const boxes = within(body as HTMLElement).getAllByRole('checkbox');

  for (const id of ids) {
    fireEvent.click(boxes[id - 1] as HTMLElement);
  }
}

async function openMenu() {
  fireEvent.click(await screen.findByRole('button', { name: 'Actions' }));

  return screen.findByRole('menu', { name: 'Actions' });
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('the actions menu', () => {
  it('lists standalone first, Export ungrouped, Mark Shipped under Fulfilment and the destructive one last below a separator', async () => {
    renderOrders();
    tick(1, 2, 3);
    const menu = await openMenu();

    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Send Report',
      'ExportDownload the rows',
      'Mark Shipped',
      'Hold order',
      'Cancel Order',
    ]);
    expect(within(menu).getByText('Fulfilment')).toBeTruthy();
    expect(within(menu).getAllByRole('separator')).toHaveLength(1);
  });

  it('is the kit menu, with the kit item on each action', async () => {
    renderOrders();
    tick(1, 2, 3);
    const menu = await openMenu();

    expect(menu.getAttribute('data-slot')).toBe('dropdown-menu-content');
    expect(within(menu).getAllByRole('menuitem').map((item) => item.getAttribute('data-slot'))).toEqual(Array.from({ length: 5 }, () => 'dropdown-menu-item'));
  });

  // A destructive action stays red whatever tone it names.
  it('marks a toned entry with its tone and keeps a destructive one destructive', async () => {
    renderOrders([meta('mark-paid', 'Mark paid', { tone: 'success' }), meta('cancel-order', 'Cancel Order', { destructive: true, tone: 'success' })], rows(2, ['mark-paid', 'cancel-order']));
    tick(1, 2);
    const menu = await openMenu();
    const item = (name: string) => within(menu).getByRole('menuitem', { name });

    expect(item('Mark paid').getAttribute('data-lathe-action-tone')).toBe('success');
    expect(item('Cancel Order').getAttribute('data-variant')).toBe('destructive');
    expect(item('Cancel Order').hasAttribute('data-lathe-action-tone')).toBe(false);
  });

  it('moves down from the first item with ArrowDown and to the last with End', async () => {
    renderOrders();
    tick(1, 2, 3);
    const menu = await openMenu();
    const item = (name: string) => within(menu).getByRole('menuitem', { name });
    item('Send Report').focus();

    fireEvent.keyDown(item('Send Report'), { key: 'ArrowDown' });
    await waitFor(() => {
      expect(document.activeElement).toBe(within(menu).getAllByRole('menuitem')[1]);
    });

    fireEvent.keyDown(document.activeElement ?? menu, { key: 'End' });
    await waitFor(() => {
      expect(document.activeElement).toBe(item('Cancel Order'));
    });
  });

  it('closes on Escape and gives the focus back to Actions', async () => {
    renderOrders();
    tick(1);
    const menu = await openMenu();
    const trigger = screen.getByRole('button', { name: 'Actions' });
    within(menu).getByRole('menuitem', { name: 'Send Report' }).focus();

    fireEvent.keyDown(document.activeElement ?? menu, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  });

  it('shows a grouped action under its group heading and the destructive ones after a separator', async () => {
    renderOrders();
    tick(1, 2, 3);
    const menu = await openMenu();
    const group = within(menu).getByRole('group', { name: 'Fulfilment' });

    expect(within(group).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Mark Shipped', 'Hold order']);
    const separator = within(menu).getByRole('separator');
    const cancel = within(menu).getByRole('menuitem', { name: 'Cancel Order' });
    expect(separator.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.compareDocumentPosition(separator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws its menu on the body, outside the content', async () => {
    renderOrders();
    tick(1);
    const menu = await openMenu();

    expect(menu.closest('#content')).toBeNull();
  });

  // The sticky end column of the table header stacks above the content, so the menu must sit outside it and on a z-50 layer.
  it('keeps the open menu out of the sticky header column and on a z-50 positioner', async () => {
    renderOrders();
    tick(1);
    const menu = await openMenu();
    const [header] = screen.getAllByRole('rowgroup');
    const endCell = within(header as HTMLElement).getAllByRole('columnheader').at(-1);

    expect(endCell?.className).toContain('sticky');
    expect(endCell?.contains(menu)).toBe(false);
    expect(menu.parentElement?.className).toMatch(/(?:^|\s)z-50(?:\s|$)/);
  });

  it('holds an icon-wide gap before an item with no icon when another item has one', async () => {
    renderOrders([meta('export', 'Export'), meta('mark-paid', 'Mark paid', { group: 'Fulfilment', icon: 'truck' })]);
    tick(1);
    const menu = await openMenu();
    const exportItem = within(menu).getByRole('menuitem', { name: 'Export' });
    const paidItem = within(menu).getByRole('menuitem', { name: 'Mark paid' });
    const gap = exportItem.firstElementChild;

    expect(gap?.getAttribute('aria-hidden')).toBe('true');
    expect(gap?.className).toContain('size-4');
    expect(gap?.className).toContain('shrink-0');
    expect(exportItem.children).toHaveLength(2);
    expect(paidItem.children).toHaveLength(2);
  });

  it('starts every label at the padding when no item has an icon', async () => {
    renderOrders([meta('export', 'Export'), meta('mark-paid', 'Mark paid', { group: 'Fulfilment' })]);
    tick(1);
    const menu = await openMenu();

    for (const item of within(menu).getAllByRole('menuitem')) {
      expect(item.children).toHaveLength(1);
      expect(item.firstElementChild?.textContent).toBe(item.textContent);
    }
  });

  it('lists only the standalone action with nothing ticked, every action once a row is, and enables a sole one at exactly one', async () => {
    renderOrders();
    let menu = await openMenu();
    const disabled = () => within(menu).getAllByRole('menuitem').filter((item) => item.getAttribute('aria-disabled') === 'true').map((item) => item.textContent);
    const close = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
      await waitFor(() => {
        expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull();
      });
    };

    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Send Report']);
    expect(disabled()).toEqual([]);

    await close();
    tick(1);
    menu = await openMenu();
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(5);
    expect(disabled()).toEqual([]);

    await close();
    tick(2);
    menu = await openMenu();
    expect(disabled()).toEqual(['Hold order']);
  });

  it('disables an action a ticked row may not run', async () => {
    renderOrders(actions, [...rows(1), ...rows(1, ['export']).map((row) => ({ ...row, id: 2 }))]);
    tick(1, 2);
    const menu = await openMenu();

    expect(within(menu).getByRole('menuitem', { name: 'Cancel Order' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('enables a hideWhenRefused action while one ticked row may run it, and disables it when none may', async () => {
    const reship = meta('reship', 'Reship', { hideWhenRefused: true });
    renderOrders([reship], [...rows(1, ['reship']), ...rows(2, []).slice(1)]);
    tick(1, 2);
    let menu = await openMenu();

    expect(within(menu).getByRole('menuitem', { name: 'Reship' }).getAttribute('aria-disabled')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Actions' }));
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull();
    });
    tick(1, 2);
    tick(2);
    menu = await openMenu();

    expect(within(menu).getByRole('menuitem', { name: 'Reship' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('closes on Escape pressed on its button and keeps the focus there', async () => {
    renderOrders();
    await openMenu();
    const trigger = screen.getByRole('button', { name: 'Actions' });
    trigger.focus();

    fireEvent.keyDown(trigger, { key: 'Escape' });

    expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on a press outside it and gives the focus back to its button', async () => {
    renderOrders();
    const menu = await openMenu();
    within(menu).getByRole('menuitem', { name: 'Send Report' }).focus();

    fireEvent.pointerDown(document.body);

    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: 'Actions' })).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions' }));
    });
  });

  it('shows no Actions button until a row is ticked when no action is standalone', async () => {
    renderOrders(actions.filter((action) => !action.standalone));

    expect(await screen.findByRole('grid')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull();
    tick(1);
    const menu = await openMenu();
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['ExportDownload the rows', 'Mark Shipped', 'Hold order', 'Cancel Order']);
  });

  it("keeps a run's response modal open after the run clears the ticked rows", async () => {
    actionModal('held', ({ data }: ActionModalProps) => <p>Held {String(data.id)}</p>);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ result: { message: null, level: 'success', effect: { type: 'modal', component: 'held', data: { id: 1 } } }, permitted: 1, skipped: 0, failed: 0, errors: [] }));
    renderOrders([meta('hold-order', 'Hold', { withoutConfirmation: true })]);
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Hold' }));

    expect(await screen.findByText('Held 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull();
  });

  it("names a run's response modal by the action, not by its component", async () => {
    actionModal('summary-modal', ({ data }: ActionModalProps) => <p>{String(data.total)} orders</p>);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ result: { message: null, level: 'success', effect: { type: 'modal', component: 'summary-modal', data: { total: 3 } } }, permitted: 1, skipped: 0, failed: 0, errors: [] }));
    renderOrders([meta('summarise-orders', 'Summarise orders', { withoutConfirmation: true })], rows(3, ['summarise-orders']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Summarise orders' }));

    const dialog = await screen.findByRole('dialog', { name: 'Summarise orders' });
    expect(await within(dialog).findByText('3 orders')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'summary-modal' })).toBeNull();
  });

  it('renders nothing without a visible action', () => {
    renderOrders([]);

    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull();
  });

  it('shows a pinned action as a button once a row is ticked', async () => {
    renderOrders([...actions, meta('flag', 'Flag', { pinned: true })]);

    await screen.findByRole('button', { name: 'Actions' });
    expect(screen.queryByRole('button', { name: 'Flag' })).toBeNull();
    tick(1);
    expect(await screen.findByRole('button', { name: 'Flag' })).toBeTruthy();
  });

  it('draws a toned pinned action in its tone, a destructive one red and the rest outlined', async () => {
    renderOrders([...actions, meta('tag-order', 'Tag order', { pinned: true, tone: 'info' }), meta('reject', 'Reject', { pinned: true, destructive: true }), meta('flag', 'Flag', { pinned: true })]);
    tick(1);

    const tag = await screen.findByRole('button', { name: 'Tag order' });

    expect(tag.getAttribute('data-lathe-button-tone')).toBe('info');
    expect(screen.getByRole('button', { name: 'Reject' }).className).toContain('cn-button-variant-destructive');
    expect(screen.getByRole('button', { name: 'Flag' }).className).toContain('cn-button-variant-outline');
    expect(screen.getByRole('button', { name: 'Flag' }).hasAttribute('data-lathe-button-tone')).toBe(false);
  });
});

describe('the action modal', () => {
  it('confirms with the count, runs on the ticked ids and toasts the result', async () => {
    const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 3 orders as shipped?' }))
      .mockResolvedValueOnce(json({ result: { message: 'Action was executed successfully.', level: 'success', effect: null }, permitted: 3, skipped: 0, failed: 0, errors: [] }));
    renderOrders();
    tick(1, 2, 3);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark Shipped' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Mark 3 orders as shipped?')).toBeTruthy();
    expect(fetch.mock.calls[0]?.[0]).toBe('/lathe/api/resources/orders/actions/mark-shipped/form?count=3');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Run Action' }));

    await waitFor(() => {
      expect(__panel.toasts.get().map((toast) => toast.message)).toEqual(['Action was executed successfully.']);
    });
    const [url, init] = fetch.mock.calls[1] ?? [];
    expect(url).toBe('/lathe/api/resources/orders/action');
    expect(JSON.parse(init?.body as string)).toMatchObject({ action: 'mark-shipped', selection: { mode: 'ids', ids: [1, 2, 3] }, fields: {} });
    expect(reload).toHaveBeenCalledWith({ only: ['table', 'count', 'tabCounts', 'summaries'] });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each([
    ['10,000+ when every matching row is selected and the count is capped', true, 'Mark 10,000+ orders as shipped?'],
    ['10,000 when the count is exact', false, 'Mark 10,000 orders as shipped?'],
  ])('confirms all matching rows as %s', async (_, capped, question) => {
    // The server fills :count from the number it is sent, without a plus.
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 10,000 orders as shipped?' }));
    renderOrders(actions, rows(3), { value: 10000, exact: !capped, capped, estimated: false });
    fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'A', ctrlKey: true, shiftKey: true });
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark Shipped' }));

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Run Action' }).disabled).toBe(false);
    });
    expect(within(dialog).getByRole('heading').textContent).toBe(question);
    expect(fetch.mock.calls[0]?.[0]).toBe('/lathe/api/resources/orders/actions/mark-shipped/form?count=10000');
  });

  it('titles a confirm by its question, 400 px wide, with the verb as the rightmost button', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 3 orders as shipped?' }));
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmText: 'Mark :count orders as shipped?', confirmButtonText: 'Mark shipped', size: 'small' })], rows(3, ['mark-shipped']));
    tick(1, 2, 3);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));

    const dialog = await screen.findByRole('dialog', { name: 'Mark 3 orders as shipped?' });
    expect(within(dialog).getByRole('heading').textContent).toBe('Mark 3 orders as shipped?');
    expect(within(dialog).getAllByRole('button').at(-1)?.textContent).toBe('Mark shipped');
    expect(dialog.className).toContain('max-w-[400px]');
  });

  it('names the one record a destructive confirm runs on and holds the focus on its safe button', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: 'Cancel order ORD-00001?' }));
    renderOrders(
      [meta('cancel-order', 'Cancel order', { destructive: true, confirmButtonText: 'Cancel order', cancelButtonText: 'Keep order', size: 'small' })],
      rows(3, ['cancel-order']),
    );
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Cancel order' }));

    const dialog = await screen.findByRole('dialog', { name: 'Cancel order ORD-00001?' });
    expect(fetch.mock.calls[0]?.[0]).toBe('/lathe/api/resources/orders/actions/cancel-order/form?count=1&resourceId=1');
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual(['Keep order', 'Cancel order']);
    await waitFor(() => {
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Cancel order' }).disabled).toBe(false);
    });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep order' }));
  });

  it('closes on Escape and gives the focus back to the button that opened it', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 1 orders as shipped?' }));
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'small' })], rows(1, ['mark-shipped']));
    tick(1);
    const trigger = await screen.findByRole('button', { name: 'Actions' });
    trigger.focus();
    fireEvent.click(trigger);
    const item = within(await screen.findByRole('menu', { name: 'Actions' })).getByRole('menuitem', { name: 'Mark shipped' });
    // A click on a button focuses it in a browser, so the item holds the focus as the menu closes.
    item.focus();
    fireEvent.click(item);
    await screen.findByRole('dialog');

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions' }));
    });
  });

  it('stays open on Escape and a scrim click while the action runs', async () => {
    let finish: (response: Response) => void = () => undefined;
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 1 orders as shipped?' }))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
      );
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'small' })], rows(1, ['mark-shipped']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));
    const dialog = await screen.findByRole('dialog');
    const run = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Mark shipped' });
    await waitFor(() => {
      expect(run.disabled).toBe(false);
    });

    fireEvent.click(run);
    await waitFor(() => {
      expect(run.disabled).toBe(true);
    });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.click(document.querySelector('.bg-scrim') as HTMLElement);

    expect(screen.getByRole('dialog')).toBe(dialog);
    finish(json({ result: { message: 'Done.', level: 'success', effect: null }, permitted: 1, skipped: 0, failed: 0, errors: [] }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('closes only the Target picker on Escape inside it', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [{ key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', value: null, stacked: false, compact: false, help: null, required: true }],
          confirmText: null,
        }),
      )
      .mockResolvedValueOnce(json({ items: [{ value: 1, display: 'sale' }], has_more: false }));
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    fireEvent.mouseDown(await within(await screen.findByRole('dialog')).findByRole('combobox'), { button: 0 });
    // In a browser the open list takes the focus, as here.
    (await screen.findByRole('option', { name: 'sale' })).focus();

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(screen.getByRole('dialog', { name: 'Merge Tags' })).toBeTruthy();
  });

  it('lines the form fields up with the title and buttons, at the dialog padding', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      json({
        fields: [{ key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', value: null, stacked: false, compact: false, help: null, required: true }],
        confirmText: null,
      }),
    );
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    const dialog = await screen.findByRole('dialog');
    const list = (await within(dialog).findByText('Target', { selector: 'label' })).parentElement?.parentElement;

    // The rows carry no sides of their own, so a negative margin would push them past the 24 px padding.
    expect(list?.className).not.toMatch(/(^|\s)-mx-/);
  });

  it('closes only the searchable Target picker on Escape in its search box', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [
            { key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', searchable: true, value: null, stacked: false, compact: false, help: null, required: true },
          ],
          confirmText: null,
        }),
      )
      .mockResolvedValue(json({ items: [{ value: 1, display: 'sale' }], has_more: false }));
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    const dialog = await screen.findByRole('dialog');
    const input = await within(dialog).findByRole('combobox', { name: 'Target' });
    // A press focuses the input in a browser; jsdom's mousedown does not.
    act(() => {
      input.focus();
    });
    fireEvent.mouseDown(input, { button: 0 });
    // The list draws on the body, outside the dialog.
    await screen.findByRole('listbox');

    fireEvent.keyDown(input, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(screen.getByRole('dialog', { name: 'Merge Tags' })).toBe(dialog);
  });

  it('opens the search picker on the first press when the field has too many options for a list', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [{ key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', value: null, stacked: false, compact: false, help: null, required: true }],
          confirmText: null,
        }),
      )
      .mockResolvedValue(json({ items: [{ value: 1, display: 'sale' }], has_more: true }));
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.mouseDown(await within(dialog).findByRole('combobox'), { button: 0 });

    // The press loads the options, finds more than a list holds and swaps in the search picker, which opens on the body.
    expect(await screen.findByRole('listbox')).toBeTruthy();
    expect(document.activeElement).toBe(dialog.querySelector('input[role="combobox"]'));
  });

  it('swaps in the search picker closed when only the focus loaded too many options', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [{ key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', value: null, stacked: false, compact: false, help: null, required: true }],
          confirmText: null,
        }),
      )
      .mockResolvedValue(json({ items: [{ value: 1, display: 'sale' }], has_more: true }));
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    const dialog = await screen.findByRole('dialog');

    fireEvent.focus(await within(dialog).findByRole('combobox'));

    // The search picker's input takes the select's place.
    await waitFor(() => {
      expect(within(dialog).getByRole('combobox', { name: 'Target' }).tagName).toBe('INPUT');
    });
    expect(fetch.mock.calls.length).toBeGreaterThan(1);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps the focus on the field when the focus alone swaps in the search picker, and ArrowDown opens it', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [{ key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', value: null, stacked: false, compact: false, help: null, required: true }],
          confirmText: null,
        }),
      )
      .mockResolvedValue(json({ items: [{ value: 1, display: 'sale' }], has_more: true }));
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    const dialog = await screen.findByRole('dialog');

    (await within(dialog).findByRole('combobox')).focus();

    await waitFor(() => {
      expect(document.activeElement).toBe(dialog.querySelector('input[role="combobox"]'));
    });

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'ArrowDown' });

    expect(await screen.findByRole('listbox')).toBeTruthy();
  });

  it('brings the focus back into the dialog when Tab starts from outside it', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 1 orders as shipped?' }));
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'small' })], rows(1, ['mark-shipped']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));
    const dialog = await screen.findByRole('dialog');
    (document.activeElement as HTMLElement | null)?.blur();

    fireEvent.keyDown(document.body, { key: 'Tab', shiftKey: true });

    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('lets a picker hang below the dialog: the overlay scrolls, not the dialog', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: null }));
    renderOrders([meta('merge-tags', 'Merge Tags', { size: 'medium' })], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    const dialog = await screen.findByRole('dialog');

    expect(dialog.className).not.toContain('overflow-y-auto');
    expect(dialog.parentElement?.className).toContain('overflow-y-auto');
  });

  it('asks for the password inside the open dialog and runs the action once it is confirmed', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 1 orders as shipped?' }))
      .mockResolvedValueOnce(json({ message: 'Password confirmation required.' }, 423))
      .mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(json({ result: { message: 'Done.', level: 'success', effect: null }, permitted: 1, skipped: 0, failed: 0, errors: [] }));
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'small' })], rows(1, ['mark-shipped']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));
    const run = await within(await screen.findByRole('dialog')).findByRole<HTMLButtonElement>('button', { name: 'Mark shipped' });
    await waitFor(() => {
      expect(run.disabled).toBe(false);
    });

    fireEvent.click(run);

    const dialog = await screen.findByRole('dialog', { name: 'Confirm your password' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: 'Mark shipped' })).toBeNull();
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Password'));

    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'password' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/lathe/api/resources/orders/actions/mark-shipped/form?count=1&resourceId=1',
      '/lathe/api/resources/orders/action',
      '/lathe/confirm-password',
      '/lathe/api/resources/orders/action',
    ]);
    expect(__panel.toasts.get().map((toast) => toast.message)).toEqual(['Done.']);
  });

  it('goes back to the dialog when the password check is cancelled', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ fields: [], confirmText: 'Mark 1 orders as shipped?' }))
      .mockResolvedValueOnce(json({ message: 'Password confirmation required.' }, 423));
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'small' })], rows(1, ['mark-shipped']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));
    const run = await within(await screen.findByRole('dialog')).findByRole<HTMLButtonElement>('button', { name: 'Mark shipped' });
    await waitFor(() => {
      expect(run.disabled).toBe(false);
    });
    fireEvent.click(run);
    const dialog = await screen.findByRole('dialog', { name: 'Confirm your password' });

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(await screen.findByRole('dialog', { name: 'Mark 1 orders as shipped?' })).toBe(dialog);
    await waitFor(() => {
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Mark shipped' }).disabled).toBe(false);
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(__panel.toasts.get()).toEqual([]);
  });

  it('is a bottom sheet on a phone with 44 px buttons, the action on top', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ fields: [], confirmText: 'Cancel order ORD-00001?' }));
    renderOrders(
      [meta('cancel-order', 'Cancel order', { destructive: true, confirmButtonText: 'Cancel order', cancelButtonText: 'Keep order', size: 'small' })],
      rows(1, ['cancel-order']),
    );
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Cancel order' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel order ORD-00001?' });

    // Below md the overlay pins the panel to the bottom edge, and app.css's [data-lathe-modal] phone
    // rule makes it full width with a square bottom edge (modal-parts.test.tsx reads that rule).
    expect(dialog.parentElement?.className).toContain('max-md:items-end');
    expect(dialog.hasAttribute('data-lathe-modal')).toBe(true);
    const keep = within(dialog).getByRole('button', { name: 'Keep order' });
    const cancel = within(dialog).getByRole('button', { name: 'Cancel order' });
    // Keep order comes first in the markup and the footer's phone rule reverses the column, so Cancel order sits on top.
    expect(keep.parentElement?.classList.contains('cn-dialog-footer')).toBe(true);
    expect(keep.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The footer rule sizes every button in it 44 px tall.
    expect(cancel.parentElement).toBe(keep.parentElement);
  });

  it('titles a form by the action name, 520 px wide', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      json({ fields: [{ key: 'note', attribute: 'note', label: 'Note', component: 'text-field', value: null, stacked: false, compact: false, help: null, required: true }], confirmText: null }),
    );
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'medium' })], rows(1, ['mark-shipped']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));

    const dialog = await screen.findByRole('dialog', { name: 'Mark shipped' });
    expect(dialog.className).toContain('max-w-[520px]');
  });

  it('gives a form a Close button after its fields, so the focus still opens on the first field', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      json({ fields: [{ key: 'note', attribute: 'note', label: 'Note', component: 'text-field', value: null, stacked: false, compact: false, help: null, required: true }], confirmText: null }),
    );
    renderOrders([meta('mark-shipped', 'Mark shipped', { confirmButtonText: 'Mark shipped', size: 'medium' })], rows(1, ['mark-shipped']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark shipped' }));

    const dialog = await screen.findByRole('dialog', { name: 'Mark shipped' });
    const close = await within(dialog).findByRole('button', { name: 'Close' });
    expect(within(dialog).getAllByRole('button').at(-1)).toBe(close);
    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the modal open with the message under its field on a 422', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [{ key: 'note', attribute: 'note', label: 'Note', component: 'text-field', value: null, stacked: false, compact: false, help: null, required: true }],
          confirmText: null,
        }),
      )
      .mockResolvedValueOnce(json({ message: 'Invalid', errors: { note: ['The note field is required.'] } }, 422));
    renderOrders();
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Mark Shipped' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Note');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Run Action' }));

    expect(await within(dialog).findByText('The note field is required.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();

    // Filling the field drops its old message.
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Fragile' } });
    expect(within(dialog).queryByText('The note field is required.')).toBeNull();
  });

  it("loads a relation field's options from the action lookup route", async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        json({
          fields: [{ key: 'target', attribute: 'target', label: 'Target', component: 'belongs-to-field', resource: 'tags', value: null, stacked: false, compact: false, help: null, required: true }],
          confirmText: null,
        }),
      )
      .mockResolvedValueOnce(json({ items: [{ value: 1, display: 'sale' }], has_more: false }));
    renderOrders([meta('merge-tags', 'Merge Tags')], rows(1, ['merge-tags']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Merge Tags' }));
    fireEvent.mouseDown(await within(await screen.findByRole('dialog')).findByRole('combobox'), { button: 0 });

    expect(await screen.findByRole('option', { name: 'sale' })).toBeTruthy();
    expect(fetch.mock.calls[1]?.[0]).toBe('/lathe/api/resources/orders/action/associatable?action=merge-tags&field=target&q=&page=1');
  });

  it('starts the progress toast of a queued export', async () => {
    vi.spyOn(router, 'reload').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ fields: [], confirmText: null }))
      .mockResolvedValueOnce(json({ result: { message: 'Export started.', level: 'success', effect: null }, permitted: 0, skipped: 0, failed: 0, errors: [], export_run: { id: 7 } }));
    const started = vi.fn();
    window.addEventListener('lathe:export-started', started);
    renderOrders();
    tick(1, 2, 3);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: /Export/ }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => {
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Run Action' }).disabled).toBe(false);
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run Action' }));

    await waitFor(() => {
      expect(started).toHaveBeenCalledTimes(1);
    });
    window.removeEventListener('lathe:export-started', started);
    expect((started.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ id: 7 });
    // The run's own toast says it started; the result's message would say it twice.
    expect(__panel.toasts.get().filter((toast) => toast.message === 'Export started.' && toast.type === 'success')).toEqual([]);
  });

  it('runs an action without confirmation at once and toasts Retry on a server error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ message: 'Server Error' }, 500));
    renderOrders();
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Send Report' }));

    await waitFor(() => {
      expect(__panel.toasts.get()[0]?.action?.label).toBe('Retry');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows Preparing file while a file action without confirmation runs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ result: { message: null, level: 'success', effect: null }, permitted: 0, skipped: 0, failed: 0, errors: [] }));
    renderOrders([meta('report', 'Download Report', { standalone: true, withoutConfirmation: true, asBlob: true })]);

    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Download Report' }));

    expect(__panel.toasts.get().map((toast) => toast.message)).toContain('Preparing file');
  });
});

describe('an action with a file field behind a password check', () => {
  // A field whose value is the chosen File itself, so the run posts multipart.
  registerField('probe-file-field', {
    index: () => null,
    detail: () => null,
    form: ({ value, onChange }) => (
      <button
        type="button"
        onClick={() => {
          onChange(new File(['sku,stock'], 'stock.csv', { type: 'text/csv' }));
        }}
      >
        {value instanceof File ? `Chosen ${value.name}` : 'Choose stock file'}
      </button>
    ),
  });
  const form = { fields: [{ key: 'sheet', attribute: 'sheet', label: 'Sheet', component: 'probe-file-field', value: null, stacked: false, compact: false, help: null, required: true }], confirmText: null };
  const ran = { result: { message: 'Stock updated.', level: 'success', effect: null }, permitted: 1, skipped: 0, failed: 0, errors: [] };

  /** The bodies the action route was sent, each read back as the file it carried. */
  function actionPosts(fetch: { mock: { calls: unknown[][] } }): (string | undefined)[] {
    return fetch.mock.calls
      .filter((call) => call[0] === '/lathe/api/resources/orders/action')
      .map((call) => {
        const body = (call[1] as RequestInit | undefined)?.body;
        const file = body instanceof FormData ? body.get('fields[sheet]') : null;

        return file instanceof File ? file.name : undefined;
      });
  }

  async function openAndRun() {
    renderOrders([meta('update-stock', 'Update Stock')], rows(1, ['update-stock']));
    tick(1);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Update Stock' }));
    const dialog = await screen.findByRole('dialog', { name: 'Update Stock' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Choose stock file' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Run Action' }));

    return dialog;
  }

  it('asks for the password, then runs the action once more with the chosen file', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(form))
      .mockResolvedValueOnce(json({ message: 'Password confirmation required.' }, 423))
      .mockResolvedValueOnce(json('', 201))
      .mockResolvedValueOnce(json(ran));
    await openAndRun();

    fireEvent.change(await screen.findByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(__panel.toasts.get().map((toast) => toast.message)).toEqual(['Stock updated.']);
    });
    expect(fetch.mock.calls.map((call) => call[0])).toEqual([
      '/lathe/api/resources/orders/actions/update-stock/form?count=1&resourceId=1',
      '/lathe/api/resources/orders/action',
      '/lathe/confirm-password',
      '/lathe/api/resources/orders/action',
    ]);
    expect(actionPosts(fetch)).toEqual(['stock.csv', 'stock.csv']);
  });

  it('keeps the action open with its file when the password check is cancelled', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(form))
      .mockResolvedValueOnce(json({ message: 'Password confirmation required.' }, 423));
    const dialog = await openAndRun();

    await screen.findByLabelText('Password');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByLabelText('Password')).toBeNull();
    });
    expect(within(dialog).getByRole('button', { name: 'Chosen stock.csv' })).toBeTruthy();
    expect(dialog.isConnected).toBe(true);
    expect(actionPosts(fetch)).toEqual(['stock.csv']);
  });

  it.each([419, 401])('opens the sign-in dialog on a %i', async (status) => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(form))
      .mockResolvedValueOnce(json({ message: 'Unauthenticated.' }, status));
    await openAndRun();

    expect(await screen.findByLabelText('Email')).toBeTruthy();
  });
});
