import { router } from '@inertiajs/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TableCell } from '../table/cells';
import { indexTable, renderPage } from './support';

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

type Cells = Record<string, { value: unknown; display: string; url?: string; newTab?: true }>;

/** Customers from the snapshot, whose Orders counts link to Orders filtered to each customer. */
function renderCustomers(change: (rows: Cells[]) => void = () => undefined) {
  const table = indexTable('customers');
  change(table.rows.map((row) => row.cells as Cells));

  renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', perPageOptions: [25], searchable: false, abilities: { create: false }, definition },
      table: { ...table, sortKeys: [] },
      state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
      count: { value: table.rows.length, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/customers' },
  );
}

function ordersCells(): HTMLElement[] {
  const index = screen.getAllByRole('columnheader').findIndex((cell) => cell.textContent === 'Orders');

  return screen.getAllByRole('row').slice(1).map((row) => row.children[index] as HTMLElement);
}

describe('cell links', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("links each customer's Orders count in the same tab", () => {
    renderCustomers();

    const links = ordersCells().map((cell) => within(cell).getByRole('link'));

    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/lathe/resources/orders?filter[customer]=2', '/lathe/resources/orders?filter[customer]=1']);
    expect(links.every((link) => !link.hasAttribute('target'))).toBe(true);
  });

  it('visits a panel path through Inertia', () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
    renderCustomers();

    fireEvent.click(within(ordersCells()[0] as HTMLElement).getByRole('link'));

    expect(visit).toHaveBeenCalledTimes(1);
  });

  it('leaves a URL outside the panel to the browser', () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
    renderCustomers((rows) => {
      const first = rows[0] as Cells;
      first.orders = { ...(first.orders as Cells[string]), url: 'https://example.com/x' };
    });

    const link = within(ordersCells()[0] as HTMLElement).getByRole('link');
    fireEvent.click(link);

    expect(link.getAttribute('href')).toBe('https://example.com/x');
    expect(link.hasAttribute('target')).toBe(false);
    expect(visit).not.toHaveBeenCalled();
  });

  it('opens a new tab with no opener when the cell asks', () => {
    renderCustomers((rows) => {
      const first = rows[0] as Cells;
      first.orders = { ...(first.orders as Cells[string]), newTab: true };
    });

    const link = within(ordersCells()[0] as HTMLElement).getByRole('link');

    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('leaves a cell with no URL as text', () => {
    renderCustomers((rows) => {
      for (const cells of rows) {
        delete (cells.orders as Cells[string]).url;
      }
    });

    expect(ordersCells().every((cell) => within(cell).queryByRole('link') === null)).toBe(true);
  });

  it('draws no link on a phone card, which is a link itself', () => {
    const cells = indexTable('customers').rows[0]?.cells as Cells;
    const { container } = render(<TableCell column={{ component: 'has-many-field' }} cell={cells.orders as Cells[string]} whole />);

    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe((cells.orders as Cells[string]).display);
  });
});
