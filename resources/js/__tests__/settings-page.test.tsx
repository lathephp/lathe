import { router } from '@inertiajs/react';
import { __panel } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FieldSchema } from '../fields/types';
import pageSource from '../pages/Page.tsx?raw';
import { renderPage } from './support';

const question = 'Leave this page? Your unsaved changes will be lost.';

function schema(key: string, label: string, overrides: Partial<FieldSchema> = {}): FieldSchema {
  return {
    key,
    attribute: key,
    label,
    component: 'text-field',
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
    ...overrides,
  };
}

const settings = {
  fields: [{ ...schema('store_name', 'Store name'), required: true }, schema('support_email', 'Support email')],
  layout: [
    {
      type: 'panel' as const,
      attribute: 'details',
      name: 'Details',
      fields: ['store_name', 'support_email'],
      toolbar: false,
      collapsible: false,
      collapsed: false,
      hideHeading: false,
      headingInCard: false,
      help: null,
      limit: null,
      columns: null,
      columnSpan: null,
      borderless: false,
    },
  ],
  values: { store_name: 'Lathe Store', support_email: 'support@lathephp.com' },
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Answers the settings GET with the form, and each PUT with the next given reply. */
function serve(...puts: Response[]) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) =>
    Promise.resolve(init?.method === 'PUT' ? (puts.shift() ?? json(200, { saved: true })) : json(200, settings)),
  );
}

function renderSettings() {
  return renderPage('Page', { pageKey: 'store-settings', pagePath: '/lathe/pages/store-settings', path: '', title: 'Store Settings', settings: true }, { url: '/lathe/pages/store-settings' });
}

const name = () => screen.findByLabelText<HTMLInputElement>(/Store name/);

beforeEach(() => {
  router.flushAll();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('settings page', () => {
  it('draws the form loaded from the settings API, in a chunk of its own', async () => {
    const fetch = serve();
    renderSettings();

    expect((await name()).value).toBe('Lathe Store');
    expect(screen.getByLabelText<HTMLInputElement>(/Support email/).value).toBe('support@lathephp.com');
    expect(screen.getByRole('heading', { level: 1, name: 'Store Settings' })).toBeTruthy();
    expect(fetch.mock.calls[0]?.[0]).toBe('/lathe/api/pages/store-settings/settings');

    expect(pageSource).toMatch(/lazy\(\(\) => import\('\.\/SettingsForm'\)\)/);
    expect(pageSource).not.toMatch(/^import .* from '\.\/SettingsForm'/m);
  });

  it('saves the typed values with a PUT, toasts and clears the unsaved status', async () => {
    const fetch = serve(json(200, { saved: true }));
    renderSettings();
    fireEvent.change(await name(), { target: { value: 'Lathe Outlet' } });

    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(__panel.toasts.get().map((toast) => toast.message)).toContain('Settings saved.');
      expect(screen.queryByText('Unsaved changes')).toBeNull();
    });
    const put = fetch.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(put?.[0]).toBe('/lathe/api/pages/store-settings/settings');
    expect(JSON.parse(put?.[1]?.body as string)).toEqual({ store_name: 'Lathe Outlet', support_email: 'support@lathephp.com' });
  });

  it('shows a 422 under the field and in the summary with no toast over Save, focuses the field and keeps what was typed', async () => {
    serve(json(422, { message: 'The store name field is required.', errors: { store_name: ['The store name field is required.'] } }));
    renderSettings();
    fireEvent.change(await name(), { target: { value: '' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const title = await screen.findByText('1 field needs a change before you can save');
    expect(within(title.parentElement as HTMLElement).getByRole('link', { name: 'Store name' })).toBeTruthy();
    expect(title.parentElement?.textContent).toContain('Store name: The store name field is required.');
    // A short form's bar sits above the shell's footer, where a toast raised over the viewport's foot covers Save.
    expect(__panel.toasts.get().map((toast) => toast.message)).not.toContain('Please fix the highlighted fields.');
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText(/Store name/));
    });
    expect(document.getElementById('field-store_name-error')?.textContent).toBe('The store name field is required.');
    expect(screen.getByLabelText<HTMLInputElement>(/Store name/).value).toBe('');
  });

  it('carries the marks of a panel form: the form attribute and the sticky footer', async () => {
    serve();
    renderSettings();
    await name();

    const form = document.querySelector('form');
    const footer = document.querySelector('[data-lathe-form-footer]');
    expect(form?.hasAttribute('data-lathe-form')).toBe(true);
    expect(form?.hasAttribute('novalidate')).toBe(true);
    expect(footer?.classList.contains('lathe-form-footer')).toBe(true);
    expect(footer?.classList.contains('sticky')).toBe(true);
    expect(within(footer as HTMLElement).getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('asks before leaving with unsaved changes, and not when clean', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    serve();
    renderSettings();
    const input = await name();

    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);

    fireEvent.change(input, { target: { value: 'Lathe Outlet' } });
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);

    router.visit('/lathe/resources/orders');
    await waitFor(() => {
      expect(confirm).toHaveBeenCalledWith(question);
    });
    expect(input.value).toBe('Lathe Outlet');
  });
});
