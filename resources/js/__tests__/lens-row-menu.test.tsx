import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RowMenuPanel } from '../index/lazy';
import { urlOf } from './preview-support';
import { indexTable, renderPage } from './support';

beforeAll(async () => {
  await RowMenuPanel.preload();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'ignore', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

// Orders' Customer totals as the server sends it, each row able to run the given actions.
function renderTotals({ rowActions, rowMenuActions }: { rowActions: string[]; rowMenuActions: string[] }) {
  const table = { ...indexTable('customer-totals'), sortKeys: [], rowMenuActions };
  table.rows.forEach((row) => Object.assign(row, { actions: rowActions }));
  const totals = { uriKey: 'customer-totals', name: 'Customer Totals', grouped: true as const };

  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table,
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: table.rows.length, exact: true, capped: false, estimated: false },
      lens: totals,
      lenses: [totals],
    },
    { url: '/lathe/resources/orders/lens/customer-totals' },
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
