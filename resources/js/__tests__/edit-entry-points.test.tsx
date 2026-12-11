import { router } from '@inertiajs/react';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RowMenuPanel } from '../index/lazy';
import { json, layout, renderList, server, text } from './edit-support';
import { cellOf } from './support';

// Ways into an edit form besides the pencil: the row menu, a row click, the sheet's repeater, and create.

let visit: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  await RowMenuPanel.preload();
});

beforeEach(() => {
  visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

async function chooseEditInMenu(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: 'Actions for Grace Hopper' }));

  return screen.findByRole('menuitem', { name: 'Edit' });
}

describe('the row menu Edit', () => {
  it('opens the dialog under editIn modal, with no visit', async () => {
    server();
    renderList('modal');

    fireEvent.click(await chooseEditInMenu());

    const dialog = await screen.findByRole('dialog');
    expect((await within(dialog).findByLabelText<HTMLInputElement>('Name')).value).toBe('Grace Hopper');
    expect(visit).not.toHaveBeenCalled();
  });

  it('is a link to the edit page under editIn page, and opens no dialog', async () => {
    server();
    renderList('page');

    const edit = await chooseEditInMenu();
    // The router is stubbed, so the click ends at the document instead of a page load.
    const stop = (event: Event) => {
      event.preventDefault();
    };
    document.addEventListener('click', stop);
    fireEvent.click(edit);
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.removeEventListener('click', stop);

    expect(edit.getAttribute('href')).toBe('/lathe/resources/customers/2/edit');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('a row click under clickAction edit', () => {
  it('opens the dialog under editIn modal, with no visit', async () => {
    server();
    renderList('modal', 'edit', false);

    fireEvent.click(cellOf('Name'));

    const dialog = await screen.findByRole('dialog');
    expect((await within(dialog).findByLabelText<HTMLInputElement>('Name')).value).toBe('Grace Hopper');
    expect(visit).not.toHaveBeenCalled();
  });

  it('visits the edit page under editIn page', () => {
    server();
    renderList('page', 'edit', false);

    fireEvent.click(cellOf('Name'));

    expect(visit).toHaveBeenCalledWith('/lathe/resources/customers/2/edit', expect.anything());
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the sheet', () => {
  it('renders a repeater field with its rows and its add button', async () => {
    const repeater = {
      ...text('lines', 'Lines', ''),
      component: 'repeater-field',
      mode: 'fields',
      fields: [text('item', 'Item', ''), text('qty', 'Qty', '')],
      blocks: [],
      reorderable: true,
      addable: true,
      deletable: true,
      collapsible: false,
      collapsed: false,
      cloneable: false,
      itemNumbers: false,
      confirmRemoval: false,
      grid: null,
      addButtonText: null,
      rowLabel: null,
      min: null,
      max: null,
      value: [
        { item: 'Widget', qty: '2' },
        { item: 'Gadget', qty: '5' },
      ],
    };
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      return Promise.resolve(
        url.endsWith('/api/resources/customers/2/update-fields')
          ? json(200, { fields: [repeater], layout: [{ ...layout[0], fields: ['lines'] }], updatedAt: '2026-12-01T09:00:00.000Z' })
          : new Response(null, { status: 204 }),
      );
    });
    renderList('sheet');

    fireEvent.click(screen.getByRole('link', { name: 'Edit Grace Hopper' }));

    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByRole('button', { name: 'Add row' })).toBeTruthy();
    expect(sheet.querySelectorAll('[data-repeater-row]')).toHaveLength(2);
    expect(within(sheet).getAllByLabelText('Item').map((input) => (input as HTMLInputElement).value)).toEqual(['Widget', 'Gadget']);
  });
});

describe('create under editIn modal', () => {
  it('stays a link to the new page and opens no dialog', async () => {
    server();
    renderList('modal');
    const create = screen.getAllByRole('link', { name: 'Create customer' })[0] as HTMLElement;
    const stop = (event: Event) => {
      event.preventDefault();
    };

    document.addEventListener('click', stop);
    fireEvent.click(create);
    await new Promise((resolve) => setTimeout(resolve, 50));
    document.removeEventListener('click', stop);

    expect(create.getAttribute('href')).toBe('/lathe/resources/customers/new');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
