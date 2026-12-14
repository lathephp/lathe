import { router } from '@inertiajs/react';
import { queryClient } from '@lathephp/core';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormFieldData } from '../fields/types';
import type { WidgetDescriptor } from '../widgets/types';
import { WidgetGrid } from '../widgets/WidgetGrid';
import { renderPage } from './support';

beforeEach(() => {
  queryClient.clear();
  window.history.replaceState({}, '', '/lathe');
});

afterEach(async () => {
  vi.restoreAllMocks();
  // Inertia's router keeps one page for the whole file; the next test starts from the first page again.
  await new Promise<void>((done) => {
    router.replace({ url: '/lathe', props: (current) => ({ ...current, dashboard, widgets: [spenders()] }), onFinish: () => { done(); } });
  });
});

function descriptor(uriKey: string, name: string, overrides: Partial<WidgetDescriptor> = {}): WidgetDescriptor {
  return {
    name,
    uriKey,
    component: 'table-widget',
    width: '1/2',
    columns: 6,
    height: 'dynamic',
    help: null,
    helpWidth: 250,
    refreshEvery: 0,
    refreshWhenActionsRun: false,
    refreshWhenFiltersChange: false,
    onlyOnDetail: false,
    requestsValue: true,
    ranges: [],
    ...overrides,
  };
}

const spenders = () => descriptor('biggest-spenders', 'Top customers', { dashboardFilters: ['country'], csv: true });

const country: FormFieldData = {
  key: 'country',
  attribute: 'country',
  label: 'Country',
  component: 'select-field',
  sortable: false,
  computed: false,
  nullable: true,
  stacked: false,
  fullWidth: false,
  columnSpan: null,
  indexWidth: null,
  borderless: false,
  compact: false,
  textAlign: 'left',
  placeholder: null,
  help: null,
  helpWidth: null,
  wrapping: false,
  section: null,
  autocomplete: null,
  meta: {},
  options: [{ value: 'US', label: 'United States' }],
  value: 'US',
};

const dashboard = {
  uriKey: 'main',
  name: 'Sales',
  description: null,
  icon: null,
  showRefreshButton: false,
  customizable: false,
  customized: false,
  ranges: [
    { value: 7, label: '7 days' },
    { value: 30, label: '30 days' },
  ],
  range: 30,
  filters: [country],
  filterValues: { country: 'US' },
};

const columns = [
  { key: 'customer', label: 'Customer' },
  { key: 'orders', label: 'Orders', align: 'right', sortable: true },
  { key: 'spent', label: 'Spent', align: 'right', sortable: true, summary: 'sum', prefix: '$', format: '.00' },
];

/** The rows and total each sort answers with, so a test can tell the answers apart. */
const answers: Record<string, { rows: Record<string, unknown>[]; summary: Record<string, number> }> = {
  none: { rows: [{ customer: 'Ada', orders: 3, spent: 1234.5 }], summary: { spent: 1234.5 } },
  desc: { rows: [{ customer: 'Ben', orders: 9, spent: 80 }], summary: { spent: 2000 } },
  asc: { rows: [{ customer: 'Cy', orders: 1, spent: 12.25 }], summary: { spent: 12.25 } },
};

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** Answers each table read with the rows of its direction; `table` overrides the payload. */
function answer(table?: (url: string) => Record<string, unknown>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = decodeURIComponent(urlOf(input));
    const direction = /direction=(asc|desc)/.exec(url)?.[1] ?? 'none';

    return Promise.resolve(
      new Response(
        JSON.stringify({
          name: 'Top customers',
          uriKey: 'biggest-spenders',
          component: 'table-widget',
          value: table?.(url) ?? { columns, ...answers[direction], emptyText: 'No Results Found...' },
        }),
        { status: 200 },
      ),
    );
  });
}

function reads(fetch: ReturnType<typeof answer>): string[] {
  return fetch.mock.calls.map(([input]) => decodeURIComponent(urlOf(input))).filter((url) => url.includes('/widgets/biggest-spenders'));
}

function card(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-lathe-widget="biggest-spenders"]');

  if (found === null) {
    throw new Error('No Top customers card.');
  }

  return found;
}

const header = (name: string) => within(card()).getByRole('columnheader', { name });
const footer = () => card().querySelector('tfoot');

describe("a table card's sortable columns", () => {
  it('draws a button in each sortable header, unsorted, and plain text in the others', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });

    await within(card()).findByText('Ada');

    expect(within(header('Orders')).getByRole('button', { name: 'Orders' })).toBeTruthy();
    expect(within(header('Spent')).getByRole('button', { name: 'Spent' })).toBeTruthy();
    expect(header('Orders').getAttribute('aria-sort')).toBe('none');
    expect(header('Spent').getAttribute('aria-sort')).toBe('none');
    expect(within(header('Customer')).queryByRole('button')).toBeNull();
    expect(header('Customer').hasAttribute('aria-sort')).toBe(false);
  });

  it('sorts descending on the first click and ascending on the second, keeping the range and the dashboard filters', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });
    await within(card()).findByText('Ada');

    fireEvent.click(within(header('Orders')).getByRole('button', { name: 'Orders' }));

    await within(card()).findByText('Ben');
    const sorted = reads(fetch).at(-1);
    expect(sorted).toContain('sort=orders&direction=desc');
    expect(sorted).toContain('range=30');
    expect(sorted).toContain('dashboard[country]=US');
    expect(header('Orders').getAttribute('aria-sort')).toBe('descending');
    expect(header('Spent').getAttribute('aria-sort')).toBe('none');

    fireEvent.click(within(header('Orders')).getByRole('button', { name: 'Orders' }));

    await within(card()).findByText('Cy');
    expect(reads(fetch).at(-1)).toContain('sort=orders&direction=asc');
    expect(header('Orders').getAttribute('aria-sort')).toBe('ascending');

    fireEvent.click(within(header('Orders')).getByRole('button', { name: 'Orders' }));

    await within(card()).findByText('Ben');
    expect(header('Orders').getAttribute('aria-sort')).toBe('descending');
  });

  it('starts another column descending', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });
    await within(card()).findByText('Ada');

    fireEvent.click(within(header('Orders')).getByRole('button', { name: 'Orders' }));
    await within(card()).findByText('Ben');
    fireEvent.click(within(header('Spent')).getByRole('button', { name: 'Spent' }));

    await waitFor(() => {
      expect(reads(fetch).at(-1)).toContain('sort=spent&direction=desc');
    });
    expect(header('Spent').getAttribute('aria-sort')).toBe('descending');
    expect(header('Orders').getAttribute('aria-sort')).toBe('none');
  });

  it('hands its sort to the CSV link', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });
    await within(card()).findByText('Ada');

    fireEvent.click(within(header('Spent')).getByRole('button', { name: 'Spent' }));
    await within(card()).findByText('Ben');
    fireEvent.click(within(card()).getByRole('button', { name: 'Menu for Top customers' }));

    expect(decodeURIComponent(within(card()).getByRole('menuitem', { name: 'Download CSV' }).getAttribute('href') ?? '')).toBe(
      '/lathe/api/dashboards/main/widgets/biggest-spenders/csv?range=30&dashboard[country]=US&sort=spent&direction=desc',
    );
  });

  it('formats a cell with its column prefix and format, and leaves a column without them plain', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });

    await within(card()).findByText('Ada');

    const row = within(card()).getByText('Ada').closest('tr');
    expect([...(row?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent)).toEqual(['Ada', '3', '$1,234.50']);
  });

  it('totals the summary column in a footer and redraws it with the answer of a sort', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });
    await within(card()).findByText('Ada');

    expect([...(footer()?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent)).toEqual(['Total', '', '$1,234.50']);

    fireEvent.click(within(header('Spent')).getByRole('button', { name: 'Spent' }));

    await within(card()).findByText('Ben');
    expect([...(footer()?.querySelectorAll('td') ?? [])].map((cell) => cell.textContent)).toEqual(['Total', '', '$2,000.00']);
  });

  it('draws no footer for a table with no summary', async () => {
    answer(() => ({ columns: [{ key: 'customer', label: 'Customer' }], rows: [{ customer: 'Ada' }], emptyText: 'No Results Found...' }));
    renderPage('Dashboard', { dashboard, widgets: [spenders()] });

    await within(card()).findByText('Ada');

    expect(footer()).toBeNull();
  });

  it('keeps the rows on screen, dimmed, while a sort loads on a card with no host range', async () => {
    let finish: (response: Response) => void = () => undefined;
    const first = new Response(JSON.stringify({ name: 'Top customers', uriKey: 'biggest-spenders', component: 'table-widget', value: { columns, ...answers.none, emptyText: '' } }));
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(first)
      .mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
    render(<WidgetGrid widgets={[spenders()]} valueUrl="/lathe/api/resources/customers/widgets" />);
    await within(card()).findByText('Ada');

    fireEvent.click(within(header('Orders')).getByRole('button', { name: 'Orders' }));

    await waitFor(() => {
      expect(within(card()).getByText('Updating…')).toBeTruthy();
    });
    expect(within(card()).getByText('Ada').closest('.opacity-60')).not.toBeNull();
    expect(within(card()).queryByRole('status', { name: 'Loading' })).toBeNull();

    finish(new Response(JSON.stringify({ name: 'Top customers', uriKey: 'biggest-spenders', component: 'table-widget', value: { columns, ...answers.desc, emptyText: '' } })));
    await within(card()).findByText('Ben');
    expect(header('Orders').getAttribute('aria-sort')).toBe('descending');
  });
});
