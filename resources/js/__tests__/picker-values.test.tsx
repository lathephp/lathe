import { __panel } from '@lathephp/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerRelationFields } from '../fields/builtin/relation';
import { FormField } from '../fields/registry';
import type { FieldSchema } from '../fields/types';
import { renderPage } from './support';

registerRelationFields();

function schema(overrides: Partial<FieldSchema> = {}): FieldSchema {
  return {
    key: 'customer',
    attribute: 'customer',
    label: 'Customer',
    component: 'belongs-to-field',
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
    kind: 'belongsTo',
    relationship: 'customer',
    resource: 'customers',
    searchable: true,
    debounce: 500,
    withTrashed: false,
    singularLabel: 'Customer',
    pluralLabel: 'Customers',
    ...overrides,
  };
}

const companies = [
  { value: 1, display: 'Acme Ltd' },
  { value: 2, display: 'Globex Inc' },
];
const persons = [{ value: 3, display: 'Ann Lee' }];

function reply(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

function server(...replies: Response[]) {
  const fetch = vi.spyOn(globalThis, 'fetch');

  for (const next of replies) {
    fetch.mockResolvedValueOnce(next);
  }

  fetch.mockResolvedValue(reply({ items: [], has_more: false }));

  return { urls: () => fetch.mock.calls.map(([input]) => decodeURIComponent(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)) };
}

function picker(field: FieldSchema, values: Record<string, unknown>) {
  return (
    <>
      <label htmlFor="field-customer">Customer</label>
      <FormField field={{ ...field, value: null }} value={null} values={values} onChange={() => undefined} id="field-customer" describedBy={undefined} invalid={false} disabled={false} />
    </>
  );
}

async function flush() {
  await act(async () => {
    for (let index = 0; index < 5; index++) {
      await Promise.resolve();
    }
  });
}

// Base UI opens the list on the press and mounts it a frame later, so this waits on the real clock for the first page.
async function openPicker() {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Customer' }));
  await waitFor(() => {
    expect(document.querySelector('[data-slot="combobox-list"]')).not.toBeNull();
  });
  await flush();
}

const options = () => screen.getAllByRole('option').map((option) => option.textContent);

beforeEach(() => {
  __panel.sharedProps.set({ basePath: '/lathe', resource: { uriKey: 'orders' }, mode: 'create', id: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a relation picker that follows another field', () => {
  it('sends the form value of the attribute it depends on', async () => {
    const { urls } = server(reply({ items: companies, has_more: false }));
    render(picker(schema({ dependsOn: ['customer_type'] }), { customer_type: 'company', number: 'A-1' }));

    await openPicker();

    expect(urls()).toEqual(['/lathe/api/resources/orders/associatable/customer?q=&page=1&values[customer_type]=company']);
    expect(options()).toEqual(['Acme Ltd', 'Globex Inc']);
  });

  it('asks again from page 1 when the value changes and replaces the options', async () => {
    const { urls } = server(reply({ items: companies, has_more: false }), reply({ items: persons, has_more: false }));
    const field = schema({ dependsOn: ['customer_type'] });
    const { rerender } = render(picker(field, { customer_type: 'company' }));

    await openPicker();
    rerender(picker(field, { customer_type: 'person' }));
    await flush();

    expect(urls()).toEqual([
      '/lathe/api/resources/orders/associatable/customer?q=&page=1&values[customer_type]=company',
      '/lathe/api/resources/orders/associatable/customer?q=&page=1&values[customer_type]=person',
    ]);
    expect(options()).toEqual(['Ann Lee']);
  });

  it('drops the options of the old value while the new ones load', async () => {
    let answer: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      answer = resolve;
    });
    server(reply({ items: companies, has_more: false }));
    vi.mocked(globalThis.fetch).mockReturnValueOnce(pending);
    const field = schema({ dependsOn: ['customer_type'] });
    const { rerender } = render(picker(field, { customer_type: 'company' }));

    await openPicker();
    rerender(picker(field, { customer_type: 'person' }));
    await flush();

    expect(screen.queryAllByRole('option')).toEqual([]);

    answer(reply({ items: persons, has_more: false }));
    await flush();

    expect(options()).toEqual(['Ann Lee']);
  });

  it('asks with the new value when the picker opens again after it changed', async () => {
    const { urls } = server(reply({ items: companies, has_more: false }), reply({ items: persons, has_more: false }));
    const field = schema({ dependsOn: ['customer_type'] });
    const { rerender } = render(picker(field, { customer_type: 'company' }));

    await openPicker();
    fireEvent.keyDown(document.getElementById('field-customer') as HTMLElement, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryAllByRole('option')).toEqual([]);
    });
    rerender(picker(field, { customer_type: 'person' }));
    await openPicker();

    expect(urls()).toEqual([
      '/lathe/api/resources/orders/associatable/customer?q=&page=1&values[customer_type]=company',
      '/lathe/api/resources/orders/associatable/customer?q=&page=1&values[customer_type]=person',
    ]);
    expect(options()).toEqual(['Ann Lee']);
  });

  it('sends the key of a picked record and skips a value that is empty or not a scalar', async () => {
    const { urls } = server();
    render(picker(schema({ dependsOn: ['region', 'empty', 'list', 'flag'] }), { region: { value: 7, display: 'North' }, empty: null, list: ['a'], flag: true }));

    await openPicker();

    expect(urls()).toEqual(['/lathe/api/resources/orders/associatable/customer?q=&page=1&values[region]=7&values[flag]=true']);
  });

  it('asks exactly as before when the field depends on nothing', async () => {
    const { urls } = server();
    render(picker(schema(), { customer_type: 'company' }));

    await openPicker();

    expect(urls()).toEqual(['/lathe/api/resources/orders/associatable/customer?q=&page=1']);
  });
});

describe('the Customer picker on the New order page', () => {
  it('carries the Customer type and lists only the companies the server returns', async () => {
    const { urls } = server(reply({ items: companies, has_more: false }));
    const base = { sortable: false, computed: false, nullable: false, stacked: false, fullWidth: false, columnSpan: null, indexWidth: null, borderless: false, compact: false, textAlign: 'left', placeholder: null, help: null, helpWidth: null, wrapping: false, section: null, autocomplete: null, meta: {} };
    renderPage('Resources/Form', {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', abilities: { create: true } },
      mode: 'create',
      id: null,
      title: 'Create Order',
      breadcrumbs: [],
      form: {
        fields: [
          { ...schema({ dependsOn: ['customer_type'] }), value: null },
          { ...base, key: 'customer_type', attribute: 'customer_type', label: 'Customer type', component: 'select-field', options: [{ value: 'person', label: 'Person' }, { value: 'company', label: 'Company' }], value: 'company' },
        ],
        layout: [{ type: 'panel', attribute: 'order', name: 'Order', fields: ['customer', 'customer_type'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false }],
      },
      submitLabel: 'Create Order',
    });

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: /Customer$/ }));
    await waitFor(() => {
      expect(screen.getAllByRole('option')).toHaveLength(2);
    });

    expect(urls()).toEqual(['/lathe/api/resources/orders/associatable/customer?q=&page=1&values[customer_type]=company']);
    expect(options()).toEqual(['Acme Ltd', 'Globex Inc']);
  });
});
