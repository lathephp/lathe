import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearUndo } from '../index/undo';
import { forgetSaves } from '../index/inlineSave';
import { cellOf, editCell, fakeInertiaServer, indexTable, renderPage } from './support';

beforeEach(() => {
  window.history.replaceState({}, '', '/lathe/resources/orders');
});

afterEach(() => {
  clearUndo();
  forgetSaves();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const definition = { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false };

// The workbench's Orders list with a Released date column added, and Placed made inline.
function orders(placed: Record<string, unknown> = { value: '2026-11-11T17:30:00Z', localValue: '2026-11-11T23:30', display: 'Nov 11, 2026, 11:30 PM' }, nullable = false) {
  const table = indexTable('orders');
  table.rows.splice(1);
  type Column = (typeof table.columns)[number];
  const base = table.columns.find((column) => column.key === 'placed_at') as Column;
  const released = { ...base, key: 'released_at', attribute: 'released_at', label: 'Released', component: 'date-field', inline: true, nullable: true } as Column;
  const dated = { ...base, inline: true, nullable } as Column;
  table.rows.forEach((row) => {
    row.updatedAt = `order-${String(row.id)}`;
    row.abilities = { ...row.abilities, update: true, inlineEdit: true };
    Object.assign(row.cells, { released_at: { value: '2026-03-01', display: 'Mar 1, 2026' }, placed_at: placed });
  });

  return { ...table, columns: [released, dated] };
}

function renderRows(placed?: Record<string, unknown>, nullable = false) {
  return renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'orders', label: 'Orders', singularLabel: 'Order', perPageOptions: [25], searchable: false, softDeletes: false, abilities: { create: false }, definition },
      table: { ...orders(placed, nullable), sortKeys: [] },
      state: { page: 1, perPage: 25, hasMorePages: false },
      count: { value: 1, exact: true, capped: false, estimated: false },
    },
    { url: '/lathe/resources/orders' },
  );
}

function reply(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

function bodies(fetch: { mock: { calls: unknown[][] } }): Record<string, unknown>[] {
  return fetch.mock.calls.map((call) => JSON.parse(typeof (call[1] as RequestInit).body === 'string' ? ((call[1] as RequestInit).body as string) : '{}') as Record<string, unknown>);
}

// The page's own table also has role grid; the calendar is the popover's dialog.
async function calendar() {
  return await screen.findByRole('dialog');
}

describe('an inline date cell', () => {
  it('opens the picker on Enter, saves the picked day and shows the reply', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ field: 'released_at', fields: { released_at: { value: '2026-03-08', display: 'Mar 8, 2026' } }, updatedAt: 'order-12' }));
    fakeInertiaServer();
    renderRows();

    await editCell('Released');
    fireEvent.click(within(await calendar()).getByRole('button', { name: /March 8th, 2026/ }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    expect(bodies(fetch)[0]?.value).toBe('2026-03-08');
    await waitFor(() => {
      expect(cellOf('Released').textContent).toContain('Mar 8, 2026');
    });
  });

  it('opens on the cell day and closes on Escape with nothing saved', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    renderRows();

    await editCell('Released');
    const picker = await calendar();

    expect(within(picker).getByRole('gridcell', { selected: true }).textContent).toBe('1');
    fireEvent.keyDown(picker, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('offers a clear on a nullable cell that sends null', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ field: 'released_at', fields: { released_at: { value: null, display: '' } }, updatedAt: 'order-12' }));
    fakeInertiaServer();
    renderRows();

    await editCell('Released');
    fireEvent.click(within(await calendar()).getByRole('button', { name: 'Clear' }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    expect(bodies(fetch)[0]?.value).toBeNull();
  });

  it('offers no clear on a required cell', async () => {
    renderRows(undefined, false);

    await editCell('Placed');

    expect(within(await calendar()).queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  it('opens the calendar from the start edge of the cell', async () => {
    renderRows();

    await editCell('Released');

    expect((await calendar()).getAttribute('data-align')).toBe('start');
  });

  it('leaves no text selected when a double-click opens it', async () => {
    renderRows();
    await editCell('Released', 'Shift');
    // The browser selects the word nearest a double-click, which may sit in the next cell.
    const range = document.createRange();
    range.selectNodeContents(cellOf('Placed'));
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    expect(window.getSelection()?.toString()).not.toBe('');

    fireEvent.doubleClick(cellOf('Released'));

    expect(window.getSelection()?.toString()).toBe('');
    await calendar();
  });
});

describe('an inline date-time cell', () => {
  it('keeps the time of day in the user zone when a day is picked', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ field: 'placed_at', fields: { placed_at: { value: '2026-11-12T17:30:00Z', localValue: '2026-11-12T23:30', display: 'Nov 12, 2026' } }, updatedAt: 'order-12' }));
    fakeInertiaServer();
    renderRows();

    await editCell('Placed');
    fireEvent.click(within(await calendar()).getByRole('button', { name: /November 12th, 2026/ }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    expect(bodies(fetch)[0]?.value).toBe('2026-11-12T23:30');
  });

  it('opens on the day of the local value, not of the UTC value', async () => {
    renderRows({ value: '2026-11-11T17:30:00Z', localValue: '2026-11-12T00:30', display: 'Nov 12, 2026, 12:30 AM' });

    await editCell('Placed');

    expect(within(await calendar()).getByRole('gridcell', { selected: true }).textContent).toBe('12');
  });

  it('sends midnight for a picked day when the cell is empty', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ field: 'placed_at', fields: { placed_at: { value: null, localValue: null, display: '' } }, updatedAt: 'order-12' }));
    fakeInertiaServer();
    renderRows({ value: null, localValue: null, display: '' }, true);

    await editCell('Placed');
    fireEvent.click(within(await calendar()).getAllByRole('button', { name: /th, \d{4}|st, \d{4}|nd, \d{4}|rd, \d{4}/ })[0] as HTMLElement);

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    expect(String(bodies(fetch)[0]?.value)).toMatch(/^\d{4}-\d{2}-\d{2}T00:00$/);
  });

  it('keeps the seconds of the time of day when a day is picked', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply({ field: 'placed_at', fields: { placed_at: { value: '2026-11-12T17:30:09Z', localValue: '2026-11-12T23:30:09', display: '' } }, updatedAt: 'order-12' }));
    fakeInertiaServer();
    renderRows({ value: '2026-11-11T17:30:09Z', localValue: '2026-11-11T23:30:09', display: '' });

    await editCell('Placed');
    fireEvent.click(within(await calendar()).getByRole('button', { name: /November 12th, 2026/ }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(1);
    });
    expect(bodies(fetch)[0]?.value).toBe('2026-11-12T23:30:09');
  });

  it('shows the value on its trigger as the cell shows it at rest', async () => {
    // The server's display of a moment is the raw value; the cell formats it.
    renderRows({ value: '2026-11-11T17:30:00Z', localValue: '2026-11-11T23:30', display: '2026-11-11T17:30:00Z' });
    const rest = cellOf('Placed').textContent;

    await editCell('Placed');
    await calendar();

    expect(screen.getByRole('button', { name: 'Placed' }).textContent).toBe(rest);
  });

  it('shows a placeholder on the trigger of an empty cell', async () => {
    renderRows({ value: null, localValue: null, display: '' }, true);

    await editCell('Placed');
    await calendar();

    expect(screen.getByRole('button', { name: 'Placed' }).textContent).toBe('Pick a date');
  });
});
