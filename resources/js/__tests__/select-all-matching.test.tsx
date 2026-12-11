import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { indexTable, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

function renderCustomers(selectAllMatching: boolean) {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('Linux x86_64');
  const { columns, rows: [first] } = indexTable('customers');
  // One page of the snapshot's first customer, each under its own id.
  const rows = Array.from({ length: 25 }, (_, index) => ({ ...first, id: index + 1 }));

  return renderPage(
    'Resources/Index',
    {
      resource: {
        uriKey: 'customers',
        label: 'Customers',
        singularLabel: 'Customer',
        perPageOptions: [25],
        searchable: false,
        abilities: { create: false },
        definition: {
          debounce: 0.5,
          paginationType: 'links',
          clickAction: 'detail',
          polling: null,
          showPollingToggle: false,
          tableStyle: 'default',
          showColumnBorders: false,
          softDeletes: false,
          selectAllMatching,
        },
      },
      table: { columns, sortKeys: [], rows, rowKey: 'id' },
      state: { page: 1, perPage: 25, hasMorePages: true, sort: '' },
      count: { value: 1000, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/customers' },
  );
}

function headerBox(): HTMLInputElement {
  const [head] = screen.getAllByRole('rowgroup');

  return within(head as HTMLElement).getByRole<HTMLInputElement>('checkbox');
}

describe('a Resource that does not select all matching', () => {
  it('shows the page count and Clear, with no Select all, once the header box is ticked', () => {
    renderCustomers(false);

    fireEvent.click(headerBox());

    expect(screen.getByText('25 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Select all/ })).toBeNull();
  });

  it('ignores mod+shift+a', () => {
    renderCustomers(false);

    fireEvent.keyDown(document.body, { key: 'A', ctrlKey: true, shiftKey: true });

    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it('still offers Select all 1,000 when the definition allows it', () => {
    renderCustomers(true);

    fireEvent.click(headerBox());

    expect(screen.getByRole('button', { name: 'Select all 1,000' })).toBeTruthy();
  });
});
