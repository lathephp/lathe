import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderPage } from './support';

// A Resource whose definition says editIn 'modal' or 'sheet' edits over the page it is on.

const question = 'Leave this page? Your unsaved changes will be lost.';

function definition(editIn: string | undefined) {
  return { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false, savedTabs: false, ...(editIn === undefined ? {} : { editIn }) };
}

function text(key: string, label: string, value: string) {
  return { key, attribute: key, label, component: 'text-field', sortable: false, computed: false, nullable: false, stacked: false, fullWidth: false, columnSpan: null, indexWidth: null, borderless: false, compact: false, textAlign: 'left', placeholder: null, help: null, helpWidth: null, wrapping: false, section: null, autocomplete: null, meta: {}, value };
}

const layout = [
  { type: 'panel', attribute: 'details', name: 'Details', fields: ['name', 'email'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false },
];
const updateFields = { fields: [text('name', 'Name', 'Bea Arthur'), text('email', 'Email', 'bea@example.com')], layout, updatedAt: '2026-12-01T09:00:00.000Z' };

function customers(editIn?: string) {
  return {
    resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', perPageOptions: [25], abilities: { create: true }, definition: definition(editIn) },
    table: {
      columns: [{ key: 'name', label: 'Name', component: 'text-field', sortable: false, sortKey: 'name' }],
      rows: [{ id: 7, title: 'Bea Arthur', cells: { name: { value: 'Bea Arthur', display: 'Bea Arthur' } }, abilities: { view: true, update: true } }],
      rowKey: 'id',
      sortKeys: [],
    },
    state: { page: 1, perPage: 25, hasMorePages: false },
  };
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Answers update-fields with the customer, and each PUT with the next of `saves`. */
function server(...saves: Response[]) {
  const puts: { url: string; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.endsWith('/api/resources/customers/7/update-fields')) {
      return Promise.resolve(json(200, updateFields));
    }

    if (init?.method === 'PUT') {
      puts.push({ url, body: JSON.parse(init.body as string) as Record<string, unknown> });

      return Promise.resolve(saves.shift() ?? json(200, { id: 7, redirect: 'customers/7' }));
    }

    return Promise.resolve(new Response(null, { status: 204 }));
  });

  return puts;
}

let visit: ReturnType<typeof vi.spyOn>;
let reload: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
  reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

function renderList(editIn?: string) {
  renderPage('Resources/Index', customers(editIn), { url: '/lathe/resources/customers' });
}

function pencil(): HTMLElement {
  return screen.getByRole('link', { name: 'Edit Bea Arthur' });
}

async function openFromPencil(): Promise<HTMLElement> {
  fireEvent.click(pencil());
  const dialog = await screen.findByRole('dialog');
  await within(dialog).findByLabelText('Name');

  return dialog;
}

function typeName(value: string) {
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Name'), { target: { value } });
}

describe('editIn modal on the list', () => {
  it('opens the edit form in a dialog on a plain click of the pencil, with no visit', async () => {
    server();
    renderList('modal');

    const dialog = await openFromPencil();

    expect(pencil().getAttribute('href')).toBe('/lathe/resources/customers/7/edit');
    expect(within(dialog).getByLabelText<HTMLInputElement>('Name').value).toBe('Bea Arthur');
    expect(within(dialog).getByRole('heading', { name: 'Bea Arthur' })).toBeTruthy();
    expect(dialog.className).toContain('max-w-[720px]');
    expect(visit).not.toHaveBeenCalled();
  });

  it('saves with a PUT, then closes, toasts and reloads the list', async () => {
    const puts = server();
    renderList('modal');
    await openFromPencil();
    typeName('Bea Smith');

    fireEvent.click(screen.getByRole('button', { name: 'Update Customer' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url).toContain('/api/resources/customers/7');
    expect(puts[0]?.body.name).toBe('Bea Smith');
    expect(puts[0]?.body._updated_at).toBe('2026-12-01T09:00:00.000Z');
    expect(__panel.toasts.get().map((toast) => toast.message)).toContain('Customer updated.');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(visit).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with a 422 message under Email, and focuses it', async () => {
    server(json(422, { message: 'Invalid.', errors: { email: ['The email has already been taken.'] } }));
    renderList('modal');
    const dialog = await openFromPencil();
    typeName('Bea Smith');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Update Customer' }));

    const email = within(dialog).getByLabelText('Email');
    await waitFor(() => {
      expect(email.getAttribute('aria-invalid')).toBe('true');
    });
    expect(within(dialog).getAllByText('The email has already been taken.').length).toBeGreaterThan(0);
    expect(document.activeElement).toBe(email);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(reload).not.toHaveBeenCalled();
  });

  it('asks the conflict question on a 409', async () => {
    server(json(409, { error: 'conflict', message: 'Changed.', updatedAt: '2026-12-01T09:00:02.000Z' }));
    renderList('modal');
    await openFromPencil();
    typeName('Bea Smith');

    fireEvent.click(screen.getByRole('button', { name: 'Update Customer' }));

    expect(await screen.findByRole('heading', { name: 'This record has changed' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save mine over theirs' })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it('asks before Escape drops typed changes: No keeps them, Yes closes', async () => {
    server();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderList('modal');
    await openFromPencil();
    typeName('Bea Smith');

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(confirm).toHaveBeenCalledWith(question);
    expect(within(screen.getByRole('dialog')).getByLabelText<HTMLInputElement>('Name').value).toBe('Bea Smith');

    confirm.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes a clean form on Escape without asking', async () => {
    server();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderList('modal');
    await openFromPencil();

    fireEvent.keyDown(document.body, { key: 'Escape' });

    expect(confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaves a Ctrl or Cmd click on the pencil to the browser', async () => {
    server();
    renderList('modal');
    // The browser would open a tab; jsdom cannot, so the click stops at the document, after the page saw it.
    const tab = (event: Event) => {
      event.preventDefault();
    };
    document.addEventListener('click', tab);

    fireEvent.click(pencil(), { ctrlKey: true });
    fireEvent.click(pencil(), { metaKey: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.removeEventListener('click', tab);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(visit).not.toHaveBeenCalled();
  });
});

describe('editIn sheet and page on the list', () => {
  it('opens a sheet from the right under editIn sheet', async () => {
    server();
    renderList('sheet');

    const dialog = await openFromPencil();

    expect(dialog.className).toContain('slide-in-from-right');
    expect(dialog.className).toContain('max-w-[560px]');
  });

  it.each(['page', undefined])('visits the edit page from the pencil under editIn %s', async (editIn) => {
    server();
    renderList(editIn);
    fireEvent.click(pencil());
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(visit).toHaveBeenCalledWith('/lathe/resources/customers/7/edit', expect.anything());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('editIn modal on the record page', () => {
  function renderDetail() {
    renderPage(
      'Resources/Detail',
      {
        resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', abilities: { create: true }, definition: definition('modal') },
        record: { id: 7, title: 'Bea Arthur', subtitle: '', avatar: null, fields: [], layout: [], abilities: { view: true, update: true, delete: false, replicate: false, restore: false, forceDelete: false }, trashed: false },
        breadcrumbs: [],
      },
      { url: '/lathe/resources/customers/7' },
    );
  }

  it('opens the dialog from the Edit button', async () => {
    server();
    renderDetail();

    fireEvent.click(screen.getByRole('link', { name: /Edit/ }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByLabelText('Name')).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
  });

  it('opens the dialog on e', async () => {
    server();
    renderDetail();

    fireEvent.keyDown(document.body, { key: 'e' });

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByLabelText('Name')).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
  });
});
