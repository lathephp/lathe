import { router } from '@inertiajs/react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, layout, text } from './edit-support';
import { firstCell, orders, panel, press, reply, urlOf } from './preview-support';
import { fakeInertiaServer, renderPage } from './support';

// The preview panel's Edit, in a file of its own: it needs the fake Inertia server a list of other tests would leave a page on.

let visit: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined);
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the preview panel Edit', () => {
  it('opens the dialog under editIn modal, with no visit', async () => {
    fakeInertiaServer();
    router.flushAll();
    window.history.replaceState({}, '', '/lathe/resources/orders');
    window.dispatchEvent(new CustomEvent('lathe-write', { detail: '/lathe/api/resources/orders' }));
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = urlOf(input);

      if (url.endsWith('/api/resources/orders/1/update-fields')) {
        return Promise.resolve(json(200, { fields: [text('number', 'Number', 'ORD-79194426')], layout: [{ ...layout[0], fields: ['number'] }], updatedAt: '2026-12-01T09:00:00.000Z' }));
      }

      return Promise.resolve(url.endsWith('/resources/orders/1/preview') ? json(200, reply(1)) : new Response(null, { status: 204 }));
    });
    const props = orders();
    props.resource.definition = { ...props.resource.definition, editIn: 'modal' } as typeof props.resource.definition;
    renderPage('Resources/Index', props, { url: '/lathe/resources/orders' });

    firstCell().focus();
    await press(' ');
    await waitFor(() => {
      expect(panel()).not.toBeNull();
    });
    const aside = panel();
    await within(aside).findByText('Placed');
    fireEvent.click(within(aside).getByRole('link', { name: 'Edit' }));

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByLabelText('Number')).toBeTruthy();
    expect(visit).not.toHaveBeenCalled();
  });
});
