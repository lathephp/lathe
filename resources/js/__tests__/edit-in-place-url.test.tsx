import { router } from '@inertiajs/react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openFromPencil, renderList, server } from './edit-support';

beforeEach(() => {
  vi.spyOn(router, 'visit').mockImplementation(() => undefined);
  vi.spyOn(router, 'reload').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('editing in place', () => {
  it('keeps the list address while the dialog is open and after its save', async () => {
    server();
    renderList('modal');

    const dialog = await openFromPencil();

    expect(window.location.pathname).toBe('/lathe/resources/customers');

    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Bea Smith' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Update Customer' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(window.location.pathname).toBe('/lathe/resources/customers');
  });
});
