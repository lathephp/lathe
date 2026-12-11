import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexTable, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

function renderOrders() {
  const { columns, rows } = indexTable('orders');
  const first = rows[0] as (typeof rows)[number];
  const cells = first.cells as Record<string, { value: unknown; display: string; tooltip?: string }>;
  const total = cells.total_cents as { value: unknown; display: string };
  const number = cells.number as { value: unknown; display: string };
  // The snapshot's orders hold no items; this one holds three.
  cells.total_cents = { ...total, tooltip: '3 items' };

  renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, abilities: { create: false }, definition },
      table: { columns, sortKeys: [], rows: [first], rowKey: 'id' },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count: { value: 1, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders' },
  );

  return { total: screen.getByText(total.display).closest('td') as HTMLElement, number: screen.getByText(number.display).closest('td') as HTMLElement };
}

describe('cell tooltips', () => {
  it('shows a cell its tooltip on hover and on focus, hides it on Escape and on leaving, and names it as the description', async () => {
    const { total, number } = renderOrders();

    await waitFor(() => {
      expect(total.getAttribute('aria-describedby')).not.toBeNull();
    });
    const tip = screen.getByRole('tooltip', { hidden: true });

    expect(tip.id).toBe(total.getAttribute('aria-describedby'));
    expect(tip.textContent).toBe('3 items');
    expect(tip.hidden).toBe(true);

    fireEvent.mouseEnter(total);
    expect(screen.getByRole('tooltip').textContent).toBe('3 items');
    fireEvent.mouseLeave(total);
    expect(tip.hidden).toBe(true);

    fireEvent.focus(total);
    expect(tip.hidden).toBe(false);
    fireEvent.keyDown(total, { key: 'Escape' });
    expect(tip.hidden).toBe(true);

    expect(total.textContent).not.toContain('3 items');
    expect(number.getAttribute('aria-describedby')).toBeNull();
  });
});
