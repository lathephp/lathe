import { router } from '@inertiajs/react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexFilter } from '../index/types';
import { choose, fakeInertiaServer, type FakeRequest, renderPage } from './support';

const loads = vi.hoisted(() => ({ count: 0 }));

// Counts the builder module's evaluations: it runs only when something imports it.
vi.mock('../index/RuleBuilder', async (original) => {
  loads.count += 1;

  return original();
});

let requests: FakeRequest[];

beforeEach(() => {
  requests = fakeInertiaServer();
  router.flushAll();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const textOps = ['contains', 'not_contains', 'is', 'starts_with', 'ends_with', 'empty'];

const rules: IndexFilter = {
  key: 'rules',
  name: 'Rules',
  component: 'rule-filter',
  options: [],
  remote: false,
  immediate: false,
  placement: 'panel',
  default: null,
  token: 'rules',
  kind: 'text',
  maxRules: 20,
  constraints: [
    { key: 'name', label: 'Name', type: 'text', operators: textOps, options: null, currency: null },
    { key: 'price_cents', label: 'Price', type: 'number', operators: ['is', 'gt', 'lt', 'between', 'empty'], options: null, currency: 'USD' },
    { key: 'released_on', label: 'Released', type: 'date', operators: ['is', 'before', 'after', 'between', 'empty'], options: null, currency: null },
    { key: 'status', label: 'Status', type: 'select', operators: ['is', 'is_not', 'empty'], options: [{ label: 'Paid', value: 'paid' }], currency: null },
    { key: 'featured', label: 'Featured', type: 'boolean', operators: ['true', 'false'], options: null, currency: null },
    { key: 'category.name', label: 'Category', type: 'text', operators: textOps, options: null, currency: null },
  ],
};

interface ProductsOptions {
  applied?: Record<string, unknown>;
  indications?: Record<string, string> | never[];
}

function products({ applied = {}, indications = [] }: ProductsOptions = {}) {
  return {
    resource: {
      uriKey: 'products',
      label: 'Products',
      singularLabel: 'Product',
      perPageOptions: [25, 50, 100],
      searchable: true,
      softDeletes: false,
      abilities: { create: false },
      definition: { debounce: 0.5 },
    },
    table: { columns: [], sortKeys: [], rows: [], rowKey: 'id' },
    state: { page: 1, perPage: 25, hasMorePages: false, sort: '' },
    filters: { available: [rules], applied, labels: [], indications },
    staleFilters: [],
    count: null,
  };
}

function bar(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-lathe-filter-bar]') as HTMLElement;
}

/** Opens the bar's list as a person does, by pressing the empty bar. */
async function openList(): Promise<HTMLInputElement> {
  const plain = screen.getByRole('searchbox', { name: 'Search products' });
  fireEvent.pointerDown(plain);
  act(() => {
    plain.focus();
  });
  fireEvent.click(plain);
  const input = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Search products' });
  await screen.findAllByRole('option');

  return input;
}

/** Picks Rules in the open list and waits for its builder. */
async function pickRules(): Promise<HTMLElement> {
  const item = screen.getByRole('option', { name: 'Rules rules:' });
  // Base UI ignores a click in the first moments after the press that opened the list.
  await vi.waitFor(() => {
    fireEvent.click(item);
    expect(screen.queryByRole('option', { name: 'Rules rules:' })).toBeNull();
  });

  return screen.findByRole('form', { name: 'Rules' });
}

function ruleRows(root: HTMLElement): HTMLElement[] {
  return within(root).getAllByRole('group', { name: 'Rule' });
}

function lastRow(root: HTMLElement): HTMLElement {
  return ruleRows(root).at(-1) as HTMLElement;
}

async function setRule(row: HTMLElement, field: string, operator: string, ...values: string[]) {
  for (const [name, label] of [
    ['Field', field],
    ['Operator', operator],
  ] as const) {
    const select = within(row).getByRole('combobox', { name });

    if (select.textContent !== label) {
      await choose(select, label);
    }
  }

  const inputs = within(row).queryAllByRole('textbox');

  values.forEach((value, index) => {
    fireEvent.change(inputs[index] as HTMLElement, { target: { value } });
  });
}

async function sentRules(): Promise<string | null> {
  await vi.waitFor(() => {
    expect(requests).toHaveLength(1);
  });

  return new URL(requests[0]?.url ?? '', 'http://localhost').searchParams.get('filter[rules]');
}

const lampsOrOffice = '{"join":"or","rules":[{"key":"name","op":"contains","value":"lamp"},{"join":"and","rules":[{"key":"price_cents","op":"gt","value":"50"},{"key":"category.name","op":"is","value":"Office"}]}]}';

describe('a rule filter in the filter bar', () => {
  // First, while no other test has imported the builder.
  it('loads its builder only once the list opens', async () => {
    renderPage('Resources/Index', products(), { url: '/lathe/resources/products' });
    const plain = screen.getByRole('searchbox', { name: 'Search products' });

    fireEvent.pointerEnter(plain);
    await vi.dynamicImportSettled();
    expect(loads.count).toBe(0);

    await openList();
    await vi.waitFor(() => {
      expect(loads.count).toBe(1);
    });
  });

  it('applies rules in a group with OR as one JSON value and one chip', async () => {
    renderPage('Resources/Index', products(), { url: '/lathe/resources/products' });
    await openList();
    const form = await pickRules();

    await setRule(lastRow(form), 'Name', 'contains', 'lamp');
    await choose(within(form).getAllByRole('combobox', { name: 'Join' })[0] as HTMLElement, 'Any rule (OR)');
    fireEvent.click(within(form).getByRole('button', { name: 'Add group' }));
    const group = within(form).getByRole('group', { name: 'Group' });
    await setRule(lastRow(group), 'Price', 'greater than', '50');
    fireEvent.click(within(group).getByRole('button', { name: 'Add rule' }));
    await setRule(lastRow(group), 'Category', 'is', 'Office');
    fireEvent.click(within(form).getByRole('button', { name: 'Apply' }));

    expect(await sentRules()).toBe(lampsOrOffice);
    expect(within(bar()).getByText('Rules: Name contains lamp or (Price > $50.00 and Category is Office)')).toBeTruthy();
  });

  it('offers no group in a group, waits for every value, and writes between as a pair and empty with no value', async () => {
    renderPage('Resources/Index', products(), { url: '/lathe/resources/products' });
    await openList();
    const form = await pickRules();
    const apply = within(form).getByRole<HTMLButtonElement>('button', { name: 'Apply' });

    fireEvent.click(within(form).getByRole('button', { name: 'Add group' }));
    expect(within(within(form).getByRole('group', { name: 'Group' })).queryByRole('button', { name: 'Add group' })).toBeNull();
    fireEvent.click(within(form).getByRole('button', { name: 'Remove group' }));

    expect(apply.disabled).toBe(true);
    await setRule(lastRow(form), 'Price', 'between', '10');
    expect(apply.disabled).toBe(true);
    fireEvent.change(within(lastRow(form)).getByRole('textbox', { name: 'To' }), { target: { value: '50' } });
    expect(apply.disabled).toBe(false);

    fireEvent.click(within(form).getAllByRole('button', { name: 'Add rule' }).at(-1) as HTMLElement);
    await setRule(lastRow(form), 'Name', 'is empty');
    expect(within(lastRow(form)).queryAllByRole('textbox')).toEqual([]);
    fireEvent.click(apply);

    expect(await sentRules()).toBe('{"join":"and","rules":[{"key":"price_cents","op":"between","value":["10","50"]},{"key":"name","op":"empty"}]}');
  });

  it('opens on the applied rules, and removing the chip drops them from the URL', async () => {
    renderPage('Resources/Index', products({ applied: { rules: lampsOrOffice }, indications: { rules: 'Rules: Name contains lamp or (Price > $50.00 and Category is Office)' } }), {
      url: `/lathe/resources/products?filter[rules]=${encodeURIComponent(lampsOrOffice)}`,
    });
    const input = await openList();
    const form = await pickRules();

    expect(within(form).getAllByRole('combobox', { name: 'Join' }).map((select) => select.textContent)).toEqual(['Any rule (OR)', 'All rules (AND)']);
    expect(
      ruleRows(form).map((row) => [
        ...within(row)
          .getAllByRole('combobox')
          .map((select) => select.textContent),
        within(row).getByRole<HTMLInputElement>('textbox').value,
      ]),
    ).toEqual([
      ['Name', 'contains', 'lamp'],
      ['Price', 'greater than', '50'],
      ['Category', 'is', 'Office'],
    ]);

    fireEvent.keyDown(input, { key: 'Escape' });
    await vi.waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Rules' })).toBeNull();
    });
    fireEvent.click(within(bar()).getByRole('button', { name: 'Remove Rules filter' }));
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect([...new URL(requests[0]?.url ?? '', 'http://localhost').searchParams.keys()]).toEqual([]);
  });

  it('keeps each rule in tab order, adds one from Add rule with the focus on its field, and wraps its rows', async () => {
    renderPage('Resources/Index', products(), { url: '/lathe/resources/products' });
    await openList();
    const form = await pickRules();

    // A button's Enter is its click; jsdom does not turn the key into one.
    fireEvent.click(within(form).getByRole('button', { name: 'Add rule' }));

    const rows = ruleRows(form);
    expect(rows).toHaveLength(2);
    expect(document.activeElement).toBe(within(rows[1] as HTMLElement).getByRole('combobox', { name: 'Field' }));
    expect([...(rows[1] as HTMLElement).querySelectorAll('button:not([tabindex="-1"]), input:not([tabindex="-1"])')].map((control) => control.getAttribute('aria-label'))).toEqual(['Field', 'Operator', 'Value', 'Remove rule']);
    expect(rows[1]?.className).toContain('flex-wrap');
  });
});

describe('a rule filter in a saved view', () => {
  it("draws the view's rules as the server's chip, and Remove leaves the view without them", async () => {
    renderPage(
      'Resources/Index',
      {
        ...products({ indications: { rules: 'Rules: Name contains lamp or (Price > $50.00 and Category is Office)' } }),
        tabs: {
          items: [],
          active: null,
          activeSaved: 7,
          saved: [{ id: 7, name: 'Lamps or office', badgeType: null, showCount: false, stale: false, filters: { rules: lampsOrOffice }, q: null, sort: null }],
        },
      },
      { url: '/lathe/resources/products?saved_tab=7' },
    );

    expect(within(bar()).getByText('Rules: Name contains lamp or (Price > $50.00 and Category is Office)')).toBeTruthy();

    fireEvent.click(within(bar()).getByRole('button', { name: 'Remove Rules filter' }));
    await vi.waitFor(() => {
      expect(requests).toHaveLength(1);
    });
    expect(new URL(requests[0]?.url ?? '', 'http://localhost').searchParams.has('filter[rules]')).toBe(false);
  });
});

describe('the rule chip text', () => {
  it('writes a plain number with its group separator, as the server does', async () => {
    const { rulesText } = await import('../index/ruleText');
    const stock = { key: 'stock', label: 'Stock', type: 'number' as const, operators: ['gt'], options: null, currency: null };

    expect(rulesText('Rules', { join: 'and', rules: [{ key: 'stock', op: 'gt', value: '1200' }] }, [stock], (key) => key)).toBe('Rules: Stock > 1,200');
  });
});

describe('a rule filter number value', () => {
  it('keeps Apply disabled until the value is a number its column takes', async () => {
    renderPage('Resources/Index', products(), { url: '/lathe/resources/products' });
    await openList();
    const form = await pickRules();
    const apply = within(form).getByRole('button', { name: 'Apply' });

    await setRule(lastRow(form), 'Price', 'greater than', 'abc');
    expect(apply).toHaveProperty('disabled', true);

    await setRule(lastRow(form), 'Price', 'greater than', '19.999');
    expect(apply).toHaveProperty('disabled', true);

    await setRule(lastRow(form), 'Price', 'greater than', '1e3');
    expect(apply).toHaveProperty('disabled', true);

    await setRule(lastRow(form), 'Price', 'greater than', ' 19.99 ');
    expect(apply).toHaveProperty('disabled', false);
  });

  it('keeps Apply disabled for a text longer than the server takes', async () => {
    renderPage('Resources/Index', products(), { url: '/lathe/resources/products' });
    await openList();
    const form = await pickRules();
    const apply = within(form).getByRole('button', { name: 'Apply' });

    await setRule(lastRow(form), 'Name', 'contains', 'a'.repeat(256));
    expect(apply).toHaveProperty('disabled', true);

    await setRule(lastRow(form), 'Name', 'contains', 'a'.repeat(255));
    expect(apply).toHaveProperty('disabled', false);
  });
});
