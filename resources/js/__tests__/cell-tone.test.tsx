import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { indexTable, renderPage } from './support';

function renderOrders() {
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
      table: { ...indexTable('orders'), sortKeys: [], columnChoice: null, allColumns: [] },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count: { value: 2, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders' },
  );
}

describe('cell tone', () => {
  it("marks an order of $1,000.00 or more for app.css's tone and weight, and leaves a small one bare", () => {
    renderOrders();

    const big = screen.getByText('$1,250.00').closest('td');
    const small = screen.getByText('$499.00').closest('td');

    expect(big?.getAttribute('data-lathe-cell-tone')).toBe('success');
    expect(big?.hasAttribute('data-lathe-cell-bold')).toBe(true);
    expect(small?.hasAttribute('data-lathe-cell-tone')).toBe(false);
    expect(small?.hasAttribute('data-lathe-cell-bold')).toBe(false);
  });
});
