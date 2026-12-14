import { router } from '@inertiajs/react';
import { queryClient } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetDescriptor } from '../widgets/types';
import { choose, renderPage } from './support';

beforeEach(() => {
  queryClient.clear();
  window.history.replaceState({}, '', '/lathe');
});

afterEach(async () => {
  vi.restoreAllMocks();
  // Inertia's router keeps one page for the whole file; the next test starts from the first page again.
  await new Promise<void>((done) => {
    router.replace({ url: '/lathe', props: (current) => ({ ...current, dashboard, widgets: cards() }), onFinish: () => { done(); } });
  });
});

function descriptor(uriKey: string, name: string, overrides: Partial<WidgetDescriptor> = {}): WidgetDescriptor {
  return {
    name,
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
    csv: true,
    ...overrides,
  };
}

const cards = (): WidgetDescriptor[] => [
  descriptor('orders-per-day', 'Orders per day', {
    choices: [
      { value: 'all', label: 'All' },
      { value: 'paid', label: 'Paid' },
      { value: 'shipped', label: 'Shipped' },
    ],
    choice: 'all',
  }),
  descriptor('revenue', 'Revenue'),
];

const dashboard = {
  uriKey: 'main',
  name: 'Sales',
  description: null,
  icon: null,
  showRefreshButton: false,
  customizable: true,
  customized: false,
  ranges: [
    { value: 7, label: '7 days' },
    { value: 30, label: '30 days' },
  ],
  range: 30,
};

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function answer(saveStatus = 200) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = urlOf(input);

    if (url.endsWith('/choice')) {
      return Promise.resolve(new Response('{}', { status: saveStatus }));
    }

    const uriKey = /widgets\/([^/?]+)/.exec(url)?.[1] ?? '';

    return Promise.resolve(
      new Response(
        JSON.stringify({
          name: uriKey,
          uriKey,
          component: 'value-widget',
          value: { value: 5, previous: null, change: null, previousLabel: null, prefix: null, suffix: null, suffixInflection: true, format: null, allowZeroResult: false, copyable: false },
        }),
        { status: 200 },
      ),
    );
  });
}

function reads(fetch: ReturnType<typeof answer>, uriKey: string): string[] {
  return fetch.mock.calls.map(([input]) => decodeURIComponent(urlOf(input))).filter((url) => url.includes(`/widgets/${uriKey}`) && !url.includes('/choice'));
}

function saves(fetch: ReturnType<typeof answer>) {
  return fetch.mock.calls
    .filter(([input]) => urlOf(input).endsWith('/orders-per-day/choice'))
    .map(([input, init]) => ({ url: urlOf(input), method: init?.method, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined }));
}

function card(uriKey: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-lathe-widget="${uriKey}"]`);

  if (found === null) {
    throw new Error(`No card ${uriKey}.`);
  }

  return found;
}

describe("a card's own choice", () => {
  it('lists its options with the current one chosen', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: cards() });

    const menu = await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });

    expect(menu.textContent).toContain('All');
    fireEvent.mouseDown(menu, { button: 0 });
    await screen.findByRole('listbox');
    expect(screen.getAllByRole('option').map((option) => [option.textContent, option.getAttribute('aria-selected')])).toEqual([
      ['All', 'true'],
      ['Paid', 'false'],
      ['Shipped', 'false'],
    ]);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('listbox')).toBeNull();
    });
    expect(within(card('revenue')).queryByRole('combobox', { name: 'Revenue choice' })).toBeNull();
  });

  it('reads the saved choice the page hands it, and sends it with the first request', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard, widgets: cards().map((widget, index) => (index === 0 ? { ...widget, choice: 'paid' } : widget)) });

    const menu = await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });

    expect(menu.textContent).toContain('Paid');
    await waitFor(() => {
      expect(reads(fetch, 'orders-per-day')).toHaveLength(1);
    });
    expect(reads(fetch, 'orders-per-day')[0]).toContain('choice=paid');
  });

  it('refetches only its own card on a pick, saves it, and shows it chosen', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard, widgets: cards() });
    await waitFor(() => {
      expect(reads(fetch, 'orders-per-day')).toHaveLength(1);
      expect(reads(fetch, 'revenue')).toHaveLength(1);
    });
    expect(reads(fetch, 'orders-per-day')[0]).toContain('choice=all');
    expect(reads(fetch, 'revenue')[0]).not.toContain('choice');

    const menu = await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });
    await choose(menu, 'Shipped');

    await waitFor(() => {
      expect(reads(fetch, 'orders-per-day')).toHaveLength(2);
    });
    expect(reads(fetch, 'orders-per-day')[1]).toContain('choice=shipped');
    expect(reads(fetch, 'revenue')).toHaveLength(1);
    expect(saves(fetch)).toEqual([{ url: '/lathe/api/dashboards/main/widgets/orders-per-day/choice', method: 'PUT', body: { choice: 'shipped' } }]);
    expect(within(card('orders-per-day')).getByRole('combobox', { name: 'Orders per day choice' }).textContent).toContain('Shipped');

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Orders per day choice' }), { button: 0 });
    expect((await screen.findByRole('option', { name: 'Shipped' })).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps the pick on screen when the save fails', async () => {
    const fetch = answer(500);
    renderPage('Dashboard', { dashboard, widgets: cards() });
    const menu = await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });

    await choose(menu, 'Paid');

    await waitFor(() => {
      expect(saves(fetch)).toHaveLength(1);
    });
    expect(within(card('orders-per-day')).getByRole('combobox', { name: 'Orders per day choice' }).textContent).toContain('Paid');
  });

  it('hands its choice to the CSV link', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: cards().map((widget, index) => (index === 0 ? { ...widget, choice: 'paid' } : widget)) });
    await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });

    fireEvent.click(within(card('orders-per-day')).getByRole('button', { name: 'Menu for Orders per day' }));

    expect(within(card('orders-per-day')).getByRole('menuitem', { name: 'Download CSV' }).getAttribute('href')).toBe('/lathe/api/dashboards/main/widgets/orders-per-day/csv?range=30&choice=paid');
  });

  it('keeps the pick through Customize and Cancel', async () => {
    const fetch = answer();
    renderPage('Dashboard', { dashboard, widgets: cards() });
    await choose(await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' }), 'Shipped');

    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    await screen.findByText('Editing layout');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    const menu = await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });
    expect(menu.textContent).toContain('Shipped');
    expect(reads(fetch, 'orders-per-day').every((url, index) => index === 0 || url.includes('choice=shipped'))).toBe(true);
  });

  it('draws no menu while Customize is open', async () => {
    answer();
    renderPage('Dashboard', { dashboard, widgets: cards() });
    await within(card('orders-per-day')).findByRole('combobox', { name: 'Orders per day choice' });

    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));

    await screen.findByText('Editing layout');
    expect(screen.queryByRole('combobox', { name: 'Orders per day choice' })).toBeNull();
  });
});
