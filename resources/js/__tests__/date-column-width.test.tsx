import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { indexTable, renderPage } from './support';

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

// From the first inline edit the columns keep their widths, so a date column whose cells are all
// empty must already be as wide as a date, or the first picked date is cut ("Mar …").
describe('a date column', () => {
  it('reserves the width of a date in each cell, empty ones included', () => {
    const table = indexTable('customers');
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

    const headers = screen.getAllByRole('columnheader');
    const since = headers.findIndex((cell) => cell.textContent.includes('Since'));
    const name = headers.findIndex((cell) => cell.textContent.includes('Name'));
    const rows = screen.getAllByRole('row').slice(1);

    expect(since).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.children[since]?.classList.contains('min-w-[calc(12ch+2.75rem)]')).toBe(true);
      expect(row.children[name]?.classList.contains('min-w-[calc(12ch+2.75rem)]')).toBe(false);
    }
  });
});
