import { router } from '@inertiajs/react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormFieldData } from '../fields/types';
import type { IndexFilter } from '../index/types';
import { choose, fakeInertiaServer, type FakeRequest, renderPage } from './support';

let requests: FakeRequest[];

beforeEach(() => {
  requests = fakeInertiaServer();
  router.flushAll();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const base = { remote: false, immediate: false, placement: 'panel', default: null };

/** A select input of a form filter, as the server sends its create-form schema. */
function selectInput(attribute: string, label: string, options: { value: string; label: string }[]): FormFieldData {
  return {
    key: attribute,
    attribute,
    label,
    component: 'select-field',
    sortable: false,
    computed: false,
    nullable: false,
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
    value: null,
  };
}

const status: IndexFilter = {
  ...base,
  key: 'status',
  name: 'Status',
  component: 'multi-select-filter',
  options: [
    { label: 'Pending', value: 'pending' },
    { label: 'Paid', value: 'paid' },
  ],
  token: 'status',
  kind: 'multiple',
};

const customer: IndexFilter = { ...base, key: 'customer', name: 'Customer', component: 'select-filter', options: null, remote: true, token: 'customer', kind: 'relation' };

const placed: IndexFilter = { ...base, key: 'placed', name: 'Placed', component: 'date-filter', options: null, token: 'placed', kind: 'date' };

const profile: IndexFilter = {
  ...base,
  key: 'customer-profile',
  name: 'Customer profile',
  component: 'form-filter',
  options: [],
  token: 'customer-profile',
  kind: 'text',
  fields: [
    selectInput('country', 'Country', [
      { value: 'US', label: 'United States' },
      { value: 'GB', label: 'United Kingdom' },
    ]),
    selectInput('type', 'Type', [
      { value: 'person', label: 'Person' },
      { value: 'company', label: 'Company' },
    ]),
  ],
};

interface OrdersOptions {
  applied?: Record<string, unknown>;
  indications?: Record<string, string> | never[];
  saved?: Record<string, unknown>;
}

/** Orders' index props, with the saved view 5 open when `saved` holds its filters. */
function orders({ applied = {}, indications = [], saved }: OrdersOptions = {}) {
  return {
    resource: {
      uriKey: 'orders',
      label: 'Orders',
      singularLabel: 'Order',
      perPageOptions: [25, 50, 100],
      searchable: true,
      softDeletes: false,
      abilities: { create: false },
      definition: { debounce: 0.5, savedTabs: true },
    },
    table: { columns: [], sortKeys: [], rows: [], rowKey: 'id' },
    state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
    filters: { available: [status, customer, placed, profile], applied, labels: [], indications },
    staleFilters: [],
    count: null,
    tabs: {
      items: [],
      active: null,
      activeSaved: saved === undefined ? null : 5,
      saved: saved === undefined ? [] : [{ id: 5, name: 'US companies', badgeType: null, showCount: false, stale: false, filters: saved, q: null, sort: null }],
    },
  };
}

const usCompanies = { country: 'US', type: 'company' };

function bar(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-lathe-filter-bar]') as HTMLElement;
}

/** Opens the bar's list as a person does, by pressing the empty bar. */
async function openList(): Promise<HTMLInputElement> {
  const plain = screen.getByRole('searchbox', { name: 'Search orders' });
  fireEvent.pointerDown(plain);
  act(() => {
    plain.focus();
  });
  fireEvent.click(plain);
  const input = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Search orders' });
  await screen.findAllByRole('option');

  return input;
}

/** Chooses Customer profile in the list and fills its form with a US company. */
async function fillUsCompany() {
  await openList();
  const item = screen.getByRole('option', { name: 'Customer profile customer-profile:' });
  // Base UI ignores a click in the first moments after the press that opened the list.
  await vi.waitFor(() => {
    fireEvent.click(item);
    expect(screen.queryByRole('option', { name: 'Customer profile customer-profile:' })).toBeNull();
  });
  await choose(await screen.findByRole('combobox', { name: 'Country' }), 'United States');
  await choose(screen.getByRole('combobox', { name: 'Type' }), 'Company');
}

describe('a form filter in the filter bar', () => {

  it('opens its form from the list and applies its inputs as filter[key][input]', async () => {
    renderPage('Resources/Index', orders(), { url: '/lathe/resources/orders' });

    await fillUsCompany();
    // The form is titled by its filter, the one name the list showed for it.
    expect(screen.getByRole('form', { name: 'Customer profile' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Customer profile' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    const query = new URL(requests[0]?.url ?? '', 'http://localhost').searchParams;
    expect([...query.entries()]).toEqual([
      ['filter[customer-profile][country]', 'US'],
      ['filter[customer-profile][type]', 'company'],
    ]);
    expect(within(bar()).getByText('Customer profile: United States, Company')).toBeTruthy();
  });

  it("shows the server's chip text once the bar's own visit lands", async () => {
    renderPage('Resources/Index', orders(), { url: '/lathe/resources/orders' });

    await fillUsCompany();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    act(() => {
      requests[0]?.respond(200, {
        component: 'Resources/Index',
        props: orders({ applied: { 'customer-profile': usCompanies }, indications: { 'customer-profile': 'Customer: US companies' } }),
        url: '/lathe/resources/orders?filter[customer-profile][country]=US&filter[customer-profile][type]=company',
      });
    });

    await vi.waitFor(() => {
      expect(within(bar()).getByText('Customer: US companies')).toBeTruthy();
    });
    expect(within(bar()).queryByText('Customer profile: United States, Company')).toBeNull();
  });

  it('opens the form on a typed key, and Enter moves into the form without a chip from the text', async () => {
    renderPage('Resources/Index', orders(), { url: '/lathe/resources/orders' });
    const input = await openList();

    fireEvent.change(input, { target: { value: 'customer-profile:x' } });
    const country = await screen.findByRole('combobox', { name: 'Country' });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(document.activeElement).toBe(country);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.getByRole('combobox', { name: 'Type' })).toBeTruthy();
    expect(within(bar()).queryByText(/Customer profile/)).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it('turns a form filter key typed after another token into a red chip, not a visit', async () => {
    renderPage('Resources/Index', orders(), { url: '/lathe/resources/orders' });
    const input = await openList();

    fireEvent.change(input, { target: { value: 'status:paid customer-profile:x' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await within(bar()).findByText('Customer profile is set in its form')).toBeTruthy();
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect([...new URL(requests[0]?.url ?? '', 'http://localhost').searchParams.entries()]).toEqual([['filter[status]', 'paid']]);
  });

  it('reads a chip from the server on a fresh load', () => {
    renderPage('Resources/Index', orders({ applied: { 'customer-profile': usCompanies }, indications: { 'customer-profile': 'Customer: US companies' } }), {
      url: '/lathe/resources/orders?filter[customer-profile][country]=US&filter[customer-profile][type]=company',
    });

    expect(within(bar()).getByText('Customer: US companies')).toBeTruthy();
  });

  it("reads Status from the server and keeps the client's text for Placed, which indicates nothing", () => {
    renderPage('Resources/Index', orders({ applied: { status: ['pending', 'paid'], placed: { from: '2026-01-01' } }, indications: { status: 'Status: Pending or Paid' } }), {
      url: '/lathe/resources/orders?filter[status][0]=pending&filter[status][1]=paid&filter[placed][from]=2026-01-01',
    });

    expect(within(bar()).getByText('Status: Pending or Paid')).toBeTruthy();
    expect(within(bar()).getByText('Placed: ≥ 2026-01-01')).toBeTruthy();
  });

  it('reads the chip of a saved view opened by ?saved_tab= from the server', () => {
    renderPage('Resources/Index', orders({ saved: { 'customer-profile': usCompanies }, indications: { 'customer-profile': 'Customer: US companies' } }), {
      url: '/lathe/resources/orders?saved_tab=5',
    });

    expect(within(bar()).getByText('Customer: US companies')).toBeTruthy();
  });
});
