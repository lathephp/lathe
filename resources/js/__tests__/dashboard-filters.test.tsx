import { router } from '@inertiajs/react';
import { queryClient } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormFieldData } from '../fields/types';
import type { WidgetDescriptor } from '../widgets/types';
import { choose, renderPage } from './support';

beforeEach(() => {
  queryClient.clear();
  window.history.replaceState({}, '', '/lathe');
});

afterEach(async () => {
  vi.restoreAllMocks();
  // Inertia's router keeps one page for the whole file, and a replace builds on it: the next test starts from this test's first page.
  await new Promise<void>((done) => {
    router.replace({ url: '/lathe', props: (current) => ({ ...current, dashboard: dashboard(), widgets }), onFinish: () => { done(); } });
  });
});

function descriptor(uriKey: string, overrides: Partial<WidgetDescriptor> = {}): WidgetDescriptor {
  return {
    name: uriKey.replace(/^./, (first) => first.toUpperCase()),
    uriKey,
    component: 'value-widget',
    width: '1/3',
    columns: 4,
    height: 'fixed',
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

function field(attribute: string, label: string, component: string, options: { value: string; label: string }[], value: unknown): FormFieldData {
  return {
    key: attribute,
    attribute,
    label,
    component,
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
    options,
    value,
  };
}

// As Sales sends them: Field::country() is a searchable select, and neither field is nullable.
const filters = [
  {
    ...field(
      'country',
      'Country',
      'select-field',
      [
        { value: 'US', label: 'United States' },
        { value: 'DE', label: 'Germany' },
      ],
      'US',
    ),
    nullable: false,
    searchable: true,
    displayUsingLabels: true,
  },
  {
    ...field(
      'status',
      'Status',
      'multi-select-field',
      [
        { value: 'pending', label: 'Pending' },
        { value: 'paid', label: 'Paid' },
      ],
      ['paid'],
    ),
    nullable: false,
    searchable: false,
    withSelectedTags: true,
  },
];

const widgets = [descriptor('revenue', { dashboardFilters: ['country', 'status'] }), descriptor('trend')];

function dashboard(overrides: Record<string, unknown> = {}) {
  return {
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
    filters,
    filterValues: { country: 'US', status: ['paid'] },
    ...overrides,
  };
}

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function valueOf(uriKey: string) {
  return {
    name: uriKey,
    uriKey,
    component: 'value-widget',
    value: { value: 5, previous: null, change: null, previousLabel: null, prefix: null, suffix: null, suffixInflection: true, format: null, allowZeroResult: false, copyable: false },
  };
}

/** Answers every value request and the filters endpoint; sends back what each call was. */
function answer() {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = urlOf(input);

    if (url.endsWith('/filters')) {
      return Promise.resolve(new Response(init?.method === 'DELETE' ? null : '{}', { status: init?.method === 'DELETE' ? 204 : 200 }));
    }

    return Promise.resolve(new Response(JSON.stringify(valueOf(/widgets\/([^/?]+)/.exec(url)?.[1] ?? '')), { status: 200 }));
  });
}

/** The decoded URLs of the value requests of one card, in order. */
function reads(fetch: ReturnType<typeof answer>, uriKey: string): string[] {
  return fetch.mock.calls.map(([input]) => decodeURIComponent(urlOf(input))).filter((url) => url.includes(`/widgets/${uriKey}`));
}

/** The calls to the filters endpoint: method and JSON body. */
function saves(fetch: ReturnType<typeof answer>): { method: string | undefined; body: unknown }[] {
  return fetch.mock.calls
    .filter(([input]) => urlOf(input).endsWith('/dashboards/main/filters'))
    .map(([, init]) => ({ method: init?.method, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined }));
}

const currentUrl = () => decodeURIComponent(window.location.pathname + window.location.search);

function card(uriKey: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-lathe-widget="${uriKey}"]`);

  if (found === null) {
    throw new Error(`No card ${uriKey}.`);
  }

  return found;
}

describe('the dashboard filter bar', () => {
  it('shows each field with its value', async () => {
    answer();
    renderPage('Dashboard', { dashboard: dashboard(), widgets });

    const country = await screen.findByRole('combobox', { name: 'Country' });

    expect(country.textContent).toContain('United States');
    expect(screen.getByText('Status')).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'Filters' })).getAllByText('Paid').length).toBeGreaterThan(0);
  });

  it('lines the fields up by their tops, so a Search box above Country leaves its label in line with Status, and Clear filters sits on the bottom row', async () => {
    answer();
    renderPage('Dashboard', { dashboard: dashboard(), widgets }, { url: '/lathe?dashboard[country]=US&dashboard[status][]=paid' });

    const bar = await screen.findByRole('group', { name: 'Filters' });
    const clear = within(bar).getByRole('button', { name: 'Clear filters' });

    expect(bar.className).toContain('items-start');
    expect(bar.className).not.toContain('items-end');
    expect(clear.className).toContain('self-end');
  });

  it('sends the page values with the first request of a card that reads them, and nothing from a card that does not', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard: dashboard(), widgets });

    await waitFor(() => {
      expect(reads(fetch, 'revenue')).toHaveLength(1);
      expect(reads(fetch, 'trend')).toHaveLength(1);
    });

    expect(reads(fetch, 'revenue')[0]).toContain('dashboard[country]=US');
    expect(reads(fetch, 'revenue')[0]).toContain('dashboard[status][]=paid');
    expect(reads(fetch, 'trend')[0]).not.toContain('dashboard[');
  });

  it('refetches only the reading card on a change, keeps the range, and writes the URL and the saved values', async () => {
    const fetch = answer();
    const replace = vi.spyOn(router, 'replace');
    renderPage('Dashboard', { dashboard: dashboard(), widgets }, { url: '/lathe?range=30&dashboard[country]=US&dashboard[status][]=paid' });
    await waitFor(() => {
      expect(reads(fetch, 'trend')).toHaveLength(1);
    });

    await choose(await screen.findByRole('combobox', { name: 'Country' }), 'Germany');

    await waitFor(() => {
      expect(reads(fetch, 'revenue')).toHaveLength(2);
    });
    const next = reads(fetch, 'revenue')[1];
    expect(next).toContain('dashboard[country]=DE');
    expect(next).toContain('dashboard[status][]=paid');
    expect(next).toContain('range=30');
    expect(reads(fetch, 'trend')).toHaveLength(1);

    const url = decodeURIComponent(String(replace.mock.calls.at(-1)?.[0].url));
    expect(url).toContain('dashboard[country]=DE');
    expect(url).toContain('dashboard[status][]=paid');
    expect(url).toContain('range=30');
    expect(currentUrl()).toContain('range=30');
    expect(currentUrl()).toContain('dashboard[country]=DE');
    expect(currentUrl()).toContain('dashboard[status][]=paid');
    expect(saves(fetch)).toEqual([{ method: 'PUT', body: { filters: { country: 'DE', status: ['paid'] } } }]);
  });

  it('keeps the filters when the range changes', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard: dashboard(), widgets });
    await waitFor(() => {
      expect(reads(fetch, 'revenue')).toHaveLength(1);
    });

    fireEvent.click(screen.getByRole('button', { name: '7 days' }));

    await waitFor(() => {
      expect(reads(fetch, 'revenue').some((url) => url.includes('range=7'))).toBe(true);
    });
    const picked = reads(fetch, 'revenue').find((url) => url.includes('range=7'));
    expect(picked).toContain('dashboard[country]=US');
    expect(picked).toContain('dashboard[status][]=paid');
    expect(currentUrl()).toContain('dashboard[country]=US');
  });

  it('clears every value with Clear filters, and the button goes away', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard: dashboard(), widgets }, { url: '/lathe?range=30&dashboard[country]=US&dashboard[status][]=paid' });
    await waitFor(() => {
      expect(reads(fetch, 'revenue')).toHaveLength(1);
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Clear filters' }));

    await waitFor(() => {
      expect(reads(fetch, 'revenue')).toHaveLength(2);
    });
    expect(reads(fetch, 'revenue')[1]).not.toContain('dashboard[');
    expect(saves(fetch)).toEqual([{ method: 'DELETE', body: undefined }]);
    expect(currentUrl()).not.toContain('dashboard[');
    expect(currentUrl()).toContain('range=30');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    expect(card('trend')).toBeTruthy();
  });

  it('draws no bar on a dashboard with no filters', async () => {
    answer();
    renderPage('Dashboard', { dashboard: dashboard({ filters: undefined, filterValues: undefined }), widgets });

    await waitFor(() => {
      expect(card('revenue')).toBeTruthy();
    });
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('puts values the page holds but the URL lacks into the URL, with no save', async () => {
    const fetch = answer();
    const replace = vi.spyOn(router, 'replace');
    renderPage('Dashboard', { dashboard: dashboard(), widgets });

    await waitFor(() => {
      expect(replace).toHaveBeenCalled();
    });
    expect(decodeURIComponent(String(replace.mock.calls[0]?.[0].url))).toBe('/lathe?dashboard[country]=US&dashboard[status][]=paid');
    expect(saves(fetch)).toEqual([]);
  });

  it('hides the bar while Customize is open', async () => {
    answer();
    renderPage('Dashboard', { dashboard: dashboard({ customizable: true }), widgets }, { url: '/lathe?dashboard[country]=US&dashboard[status][]=paid' });
    await screen.findByRole('group', { name: 'Filters' });

    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));

    await screen.findByText('Editing layout');
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull();
  });
});
