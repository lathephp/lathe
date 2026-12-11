import { router } from '@inertiajs/react';
import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pagination } from '../index/lazy';
import { applyChanges, parseQuery, toQuery } from '../index/useIndexState';
import { choose, indexTable, optionLabels, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

/** The Orders table from the server's snapshot, its first row repeated under new keys. */
function table(count: number) {
  const { rows, ...rest } = indexTable('orders');
  const [first] = rows;

  return { ...rest, sortKeys: [], rows: Array.from({ length: count }, (_, index) => ({ ...first, id: index + 1 })) };
}

interface Options {
  selectAllMatching?: boolean;
  state?: { page: number; perPage: number | 'all'; hasMorePages: boolean };
  count?: { value: number; exact: boolean; capped: boolean; estimated: boolean };
  rowCount?: number;
}

function renderOrders(options: Options = {}) {
  return renderPage(
    'Resources/Index',
    {
      resource: {
        uriKey: 'orders',
        label: 'Orders',
        singularLabel: 'Order',
        perPageOptions: [25, 50, 100, 'all'],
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
          countCap: 10000,
          ...(options.selectAllMatching === undefined ? {} : { selectAllMatching: options.selectAllMatching }),
        },
      },
      table: table(options.rowCount ?? 25),
      state: { sort: '', ...(options.state ?? { page: 1, perPage: 25, hasMorePages: true }) },
      // No count key at all is a count still loading.
      ...(options.count === undefined ? {} : { count: options.count }),
    },
    { url: '/lathe/resources/orders' },
  );
}

describe('the All page size', () => {
  it('lists All under a known count and visits with per_page=all', async () => {
    const visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
    renderOrders({ count: { value: 60, exact: true, capped: false, estimated: false } });

    expect(await optionLabels(screen.getByLabelText('Per page'))).toEqual(['25', '50', '100', 'All']);

    await choose(screen.getByLabelText('Per page'), 'All');

    expect(visit.mock.calls[0]?.[1]).toMatchObject({ data: { per_page: 'all' } });
  });

  it('leaves All out over a capped count', async () => {
    renderOrders({ count: { value: 10000, exact: false, capped: true, estimated: false } });

    expect(await optionLabels(screen.getByLabelText('Per page'))).toEqual(['25', '50', '100']);
  });

  it('leaves All out over an exact count above the cap', async () => {
    renderOrders({ count: { value: 50000, exact: true, capped: false, estimated: false } });

    expect(await optionLabels(screen.getByLabelText('Per page'))).toEqual(['25', '50', '100']);
  });

  it('leaves All out while the count loads', async () => {
    renderOrders();

    expect(await optionLabels(screen.getByLabelText('Per page'))).toEqual(['25', '50', '100']);
  });

  it('shows All as chosen and no pager when every row is on the page', async () => {
    // The pager's code loads first, so a missing pager means the footer left it out.
    await Pagination.preload();
    renderOrders({
      state: { page: 1, perPage: 'all', hasMorePages: false },
      count: { value: 60, exact: true, capped: false, estimated: false },
      rowCount: 60,
    });

    expect(await screen.findByText('1–60 of 60')).toBeTruthy();
    expect(screen.getByLabelText('Per page').textContent).toBe('All');
    expect(screen.queryByRole('button', { name: '1' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  });

  // An All page may hold up to the count cap, past the 1,000 ids a selection may name, and it holds
  // every matching row, so ticking it whole selects them as the query.
  it('selects every matching row when the header ticks an All page', () => {
    renderOrders({ state: { page: 1, perPage: 'all', hasMorePages: false }, count: { value: 60, exact: true, capped: false, estimated: false }, rowCount: 60 });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));

    expect(screen.getByRole('status').textContent).toContain('All 60 selected');
  });

  it('ticks the rows by id on an All page of a list that never selects all matching', () => {
    renderOrders({ selectAllMatching: false, state: { page: 1, perPage: 'all', hasMorePages: false }, count: { value: 60, exact: true, capped: false, estimated: false }, rowCount: 60 });

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));

    expect(screen.getByRole('status').textContent).toContain('60 selected');
    expect(screen.getByRole('status').textContent).not.toContain('All');
  });

  it('keeps per_page=all in the URL state, so a sort or a filter stays on All', () => {
    expect(toQuery(applyChanges(parseQuery('?per_page=all'), { sort: 'name' }), { perPage: 25 })).toEqual({ sort: 'name', per_page: 'all' });
  });
});
