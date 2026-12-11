import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RowMenuPanel } from '../index/lazy';
import { firstCell, panel, press, urlOf } from './preview-support';
import { cellOf, editCell, indexTable, renderPage } from './support';

beforeAll(async () => {
  await RowMenuPanel.preload();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'ignore', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

// Orders' Customer totals as the server sends it, each row able to run the given actions.
function renderTotals({ rowActions = [], rowMenuActions = [], url = '/lathe/resources/orders/lens/customer-totals', searchPlaceholder }: { rowActions?: string[]; rowMenuActions?: string[]; url?: string; searchPlaceholder?: string } = {}) {
  const table = { ...indexTable('customer-totals'), sortKeys: [], rowMenuActions };
  table.rows.forEach((row) => Object.assign(row, { actions: rowActions }));
  const totals = { uriKey: 'customer-totals', name: 'Customer Totals', grouped: true as const };

  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: searchPlaceholder !== undefined, searchPlaceholder, softDeletes: false, abilities: { create: false }, definition },
      table,
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: table.rows.length, exact: true, capped: false, estimated: false },
      lens: totals,
      lenses: [totals],
    },
    { url },
  );
}

describe("a grouped lens row's menu", () => {
  it('draws no menu for a row whose only action runs on ticked rows', () => {
    renderTotals({ rowActions: ['export'], rowMenuActions: [] });

    expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
  });

  it("lists its row actions from the lens's own action list", async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ actions: [] }), { status: 200 }));
    renderTotals({ rowActions: ['export', 'collect-rows'], rowMenuActions: ['collect-rows'] });

    fireEvent.click(screen.getAllByRole('button', { name: /^Actions for/ })[0] as HTMLElement);

    await waitFor(() => {
      expect(fetch.mock.calls.map(([url]) => urlOf(url))).toContain('/lathe/api/resources/orders/lenses/customer-totals/actions?display=table-row');
    });
  });
});

describe('a grouped lens row and the preview panel', () => {
  it('opens no preview on Space, since the row is no record', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    renderTotals();

    firstCell().focus();
    await press(' ');

    expect(panel()).toBeNull();
    expect(fetch.mock.calls.map(([url]) => urlOf(url)).filter((url) => url.includes('/preview'))).toEqual([]);
  });

  it('opens no preview from a ?preview= link', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    window.history.replaceState(null, '', '/lathe/resources/orders/lens/customer-totals?preview=1');
    renderTotals({ url: '/lathe/resources/orders/lens/customer-totals?preview=1' });

    expect(panel()).toBeNull();
  });
});

// jsdom lays nothing out; the browser shots at 390 and 1280 hold the widths.
describe("a grouped lens's editable Customer cell", () => {
  it('cuts a long name inside its column, as a read-only cell does', () => {
    renderTotals();

    const name = cellOf('Customer').querySelector('[data-inline-cell] > .truncate');
    expect(name?.textContent).toBe(indexTable('customer-totals').rows[0]?.cells.customer_name.display);
  });

  it('keeps its editor to the width of the cell on a phone', async () => {
    renderTotals();

    await editCell('Customer');
    const input = await screen.findByRole<HTMLInputElement>('textbox', { name: 'Customer' });

    expect(input.className).toContain('max-md:w-full!');
  });
});

describe("a grouped lens's search box", () => {
  it('says what the lens searches', () => {
    renderTotals({ searchPlaceholder: 'Search customers' });

    expect(screen.getByRole('searchbox', { name: 'Search customers' })).toBeDefined();
  });
});

// jsdom lays nothing out; the browser probe and shots at 390 and 1280 hold the widths.
describe("a grouped lens's columns", () => {
  it('wrap the first column on a phone, so a long name reads whole and the totals beside it fit', () => {
    renderTotals();

    const name = cellOf('Customer');
    expect(name.className).toContain('max-md:[&_.truncate]:whitespace-normal');
    expect(name.className).not.toContain('max-md:max-w-');
    // The tick sits at the toolbar's inset, which leaves the name the room.
    expect(name.previousElementSibling?.className).toContain('max-md:ps-3');
  });

  it('hold Orders and Spent to fixed widths, so a search or a sort moves no column', () => {
    renderTotals();

    expect([cellOf('Orders').style.width, cellOf('Spent').style.width]).toEqual(['96px', '112px']);
  });
});
