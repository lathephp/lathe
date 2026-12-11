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

  it('keeps the tip inside the window by a cell near its right edge, and wraps a long word', async () => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1280);
    const { total } = renderOrders();
    vi.spyOn(total, 'getBoundingClientRect').mockReturnValue({ left: 1200, right: 1270, top: 80, bottom: 100, width: 70, height: 20, x: 1200, y: 80, toJSON: () => ({}) });

    await waitFor(() => {
      expect(total.getAttribute('aria-describedby')).not.toBeNull();
    });
    fireEvent.mouseEnter(total);
    const tip = screen.getByRole('tooltip');

    // 24rem wide at most, 8 px from the window's edge.
    expect(tip.style.left).toBe('888px');
    expect(tip.className).toContain('max-w-96');
    expect(tip.className).toContain('wrap-anywhere');
  });

  it('hides an open tip on Escape and keeps the ticked rows', async () => {
    const { total } = renderOrders();
    const tick = screen.getAllByRole('checkbox').find((box) => box.getAttribute('aria-label')?.startsWith('Select ORD')) as HTMLInputElement;
    fireEvent.click(tick);
    expect(tick.checked).toBe(true);

    await waitFor(() => {
      expect(total.getAttribute('aria-describedby')).not.toBeNull();
    });
    fireEvent.focus(total);
    fireEvent.keyDown(total, { key: 'Escape' });

    expect(screen.getByRole('tooltip', { hidden: true }).hidden).toBe(true);
    expect(tick.checked).toBe(true);
  });

  it('cuts a cell past its limit after that many characters and tips it whole', async () => {
    const { columns, rows } = indexTable('orders');
    const first = rows[0] as (typeof rows)[number];
    const cells = first.cells as Record<string, { value: unknown; display: string; tooltip?: string; limit?: number }>;
    const number = cells.number as { value: unknown; display: string };
    cells.number = { ...number, display: 'Mechanical keyboard with brown switches', limit: 20 };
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

    const cell = screen.getByText('Mechanical keyboard …').closest('td') as HTMLElement;
    await waitFor(() => {
      expect(cell.getAttribute('aria-describedby')).not.toBeNull();
    });
    expect(document.getElementById(cell.getAttribute('aria-describedby') as string)?.textContent).toBe('Mechanical keyboard with brown switches');
  });
});
