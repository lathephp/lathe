import { fireEvent, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { indexTable, renderPage } from './support';

// The Customers list and the edit form replies the edit-in-place tests share.

export function definition(editIn: string | undefined, clickAction = 'detail') {
  return { debounce: 0.5, paginationType: 'links', clickAction, polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false, savedTabs: false, ...(editIn === undefined ? {} : { editIn }) };
}

export function text(key: string, label: string, value: string) {
  return { key, attribute: key, label, component: 'text-field', sortable: false, computed: false, nullable: false, stacked: false, fullWidth: false, columnSpan: null, indexWidth: null, borderless: false, compact: false, textAlign: 'left', placeholder: null, help: null, helpWidth: null, wrapping: false, section: null, autocomplete: null, meta: {}, value };
}

export const layout = [
  { type: 'panel', attribute: 'details', name: 'Details', fields: ['name', 'email'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false },
];
const updateFields = { fields: [text('name', 'Name', 'Grace Hopper'), text('email', 'Email', 'grace@example.com')], layout, updatedAt: '2026-12-01T09:00:00.000Z' };

function customers(editIn?: string, clickAction?: string, inline = true) {
  const table = indexTable('customers');

  if (!inline) {
    // A cell that edits in place is no link, so a row click needs rows that do not.
    for (const row of table.rows) {
      row.abilities.inlineEdit = false;
    }
  }

  return {
    resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', perPageOptions: [25], abilities: { create: true }, definition: definition(editIn, clickAction) },
    // The snapshot holds the columns and rows; the server sends the sortable keys beside them.
    table: { ...table, sortKeys: [] },
    state: { page: 1, perPage: 25, hasMorePages: false },
  };
}

export function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Answers update-fields with the customer, and each PUT with the next of `saves`. */
export function server(...saves: Response[]) {
  const puts: { url: string; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.endsWith('/api/resources/customers/2/update-fields')) {
      return Promise.resolve(json(200, updateFields));
    }

    if (init?.method === 'PUT') {
      puts.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });

      return Promise.resolve(saves.shift() ?? json(200, { id: 2, redirect: 'customers/2' }));
    }

    return Promise.resolve(new Response(null, { status: 204 }));
  });

  return puts;
}

export function renderList(editIn?: string, clickAction?: string, inline = true) {
  renderPage('Resources/Index', customers(editIn, clickAction, inline), { url: '/lathe/resources/customers' });
}

export function pencil(): HTMLElement {
  return screen.getByRole('link', { name: 'Edit Grace Hopper' });
}

export async function openFromPencil(): Promise<HTMLElement> {
  fireEvent.click(pencil());
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByLabelText('Name');

  return dialog;
}
