import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { definition, json, openFromPencil, pencil, renderList, server } from './edit-support';
import { renderPage } from './support';

// A Resource whose definition says editIn 'modal' or 'sheet' edits over the page it is on.

const question = 'Leave this page? Your unsaved changes will be lost.';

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

function typeName(value: string) {
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Name'), { target: { value } });
}

describe('editIn modal on the list', () => {
  it('opens the edit form in a dialog on a plain click of the pencil, with no visit', async () => {
    server();
    renderList('modal');

    const dialog = await openFromPencil();

    expect(pencil().getAttribute('href')).toBe('/lathe/resources/customers/2/edit');
    expect(within(dialog).getByLabelText<HTMLInputElement>('Name').value).toBe('Grace Hopper');
    expect(within(dialog).getByRole('heading', { name: 'Grace Hopper' })).toBeTruthy();
    expect(dialog.className).toContain('max-w-[720px]');
    expect(visit).not.toHaveBeenCalled();
    // A form's mark, so a style's phone rule (nova's 44 px controls) reaches the overlay as it does the page.
    expect(within(dialog).getByLabelText('Name').closest('form')?.hasAttribute('data-lathe-form')).toBe(true);
  });

  // Its final size from the click, so nothing grows when the form arrives: the full screen at 390.
  it('opens at its final size with its footer while the form loads', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => undefined));
    renderList('modal');

    fireEvent.click(pencil());
    const dialog = await screen.findByRole('dialog');

    expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Update Customer' }).disabled).toBe(true);
    expect(dialog.className.split(' ')).toEqual(expect.arrayContaining(['md:h-[80vh]', 'max-md:h-svh']));
  });

  // The title outranks the form's headings in every style; a form of one section needs no heading under it.
  it('heads with the record title at a heading size, over a one-section form with no section heading', async () => {
    server();
    renderList('modal');

    const dialog = await openFromPencil();

    expect(within(dialog).getByRole('heading', { name: 'Grace Hopper' }).className.split(' ')).toEqual(expect.arrayContaining(['text-lg', 'font-semibold']));
    expect(within(dialog).queryByRole('heading', { name: 'Details' })).toBeNull();
    expect(within(dialog).getByRole('region', { name: 'Details' })).toBeTruthy();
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
    expect(puts[0]?.url).toContain('/api/resources/customers/2');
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
    // The form moves focus in an effect after the error renders, so the attribute can show first.
    await waitFor(() => {
      expect(document.activeElement).toBe(email);
    });
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(reload).not.toHaveBeenCalled();
    // The overlay's summary says it: a toast would only cover the overlay's footer.
    expect(__panel.toasts.get().map((toast) => toast.message)).not.toContain('Please fix the highlighted fields.');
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

  // The Update button that opened the question was disabled by the save, so the focus has nowhere to go back to.
  it('puts the focus back in the form after Load their version', async () => {
    server(json(409, { error: 'conflict', message: 'Changed.', updatedAt: '2026-12-01T09:00:02.000Z' }));
    renderList('modal');
    const dialog = await openFromPencil();
    typeName('Bea Smith');
    const update = within(dialog).getByRole('button', { name: 'Update Customer' });
    update.focus();

    fireEvent.click(update);
    fireEvent.click(await screen.findByRole('button', { name: 'Load their version' }));

    await waitFor(() => {
      expect(within(dialog).getByLabelText<HTMLInputElement>('Name').value).toBe('Grace Hopper');
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(within(dialog).getByLabelText('Name'));
    });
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

    expect(visit).toHaveBeenCalledWith('/lathe/resources/customers/2/edit', expect.anything());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('editIn modal on the record page', () => {
  function renderDetail() {
    renderPage(
      'Resources/Detail',
      {
        resource: { uriKey: 'customers', label: 'Customers', singularLabel: 'Customer', abilities: { create: true }, definition: definition('modal') },
        record: { id: 2, title: 'Grace Hopper', subtitle: '', avatar: null, fields: [], layout: [], abilities: { view: true, update: true, delete: false, replicate: false, restore: false, forceDelete: false }, trashed: false },
        breadcrumbs: [],
      },
      { url: '/lathe/resources/customers/2' },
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
