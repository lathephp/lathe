import { __panel } from '@lathephp/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster } from '../components/Toaster';
import { NotificationCenter } from '../notifications/NotificationCenter';
import { renderPage } from './support';

interface Action {
  text: string;
  url: string;
  icon: string | null;
  style: string;
  openInNewTab: boolean;
}

function item(id: string, message: string, extra: { actions?: Action[]; duration?: number | null; readAt?: string | null; createdAt?: string } = {}) {
  return {
    id,
    type: 'App\\Notifications\\Sent',
    icon: 'information-circle',
    message,
    body: `${message} body`,
    notificationType: 'info',
    actions: [] as Action[],
    duration: null as number | null,
    readAt: null as string | null,
    createdAt: '2020-10-14T10:00:00+00:00',
    createdAtHuman: '5 minutes ago',
    ...extra,
  };
}

let count = 0;
let list: ReturnType<typeof item>[] = [];
const calls: string[] = [];

function reply(body: unknown, status = 200) {
  return Promise.resolve(new Response(body === null ? null : JSON.stringify(body), { status }));
}

beforeEach(() => {
  count = 0;
  list = [];
  calls.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const call = `${init?.method ?? 'GET'} ${url}`;
      calls.push(call);

      if (call === 'GET /lathe/api/notifications/count') {
        return reply({ count });
      }

      if (call === 'GET /lathe/api/notifications') {
        return reply({ notifications: list, unreadCount: list.filter((n) => n.readAt === null).length });
      }

      return reply(null, 204);
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount(showUnreadCount = false) {
  return render(
    <>
      <NotificationCenter basePath="/lathe" pollingInterval={7} showUnreadCount={showUnreadCount} />
      <Toaster />
    </>,
  );
}

async function tick(seconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
  });
}

async function settle() {
  await tick(0);
}

function bell(): HTMLElement {
  return screen.getByRole('button', { name: /Notifications/ });
}

async function openPanel() {
  fireEvent.keyDown(document.body, { key: 'n' });
  await settle();
}

// The bell and its panel load lazily; loading them once here keeps the fake timers from racing the import.
beforeAll(async () => {
  await import('../notifications/NotificationPanel');
  await import('../notifications/NotificationCenter');
});

describe('bell', () => {
  it('shows a brand dot when unread exist', async () => {
    count = 3;
    mount();
    await settle();

    expect(bell().querySelector('[data-testid="unread-dot"]')?.className).toContain('bg-brand');
    expect(bell().textContent).toBe('');
  });

  it('shows no dot at zero', async () => {
    mount();
    await settle();

    expect(bell().querySelector('[data-testid="unread-dot"]')).toBeNull();
  });

  it('shows the number with show_unread_count, and 99+ above 99', async () => {
    count = 100;
    mount(true);
    await settle();
    expect(bell().textContent).toBe('99+');
    // The count wears the primary pair in every style, sera's bare badge too.
    const badge = within(bell()).getByText('99+');
    expect(badge.matches('[data-slot="badge"].cn-badge')).toBe(true);
    expect(badge.classList).toContain('bg-primary');
    expect(badge.classList).toContain('text-primary-foreground');
    expect(badge.classList).not.toContain('text-destructive-foreground');

    count = 12;
    await tick(7);
    expect(bell().textContent).toBe('12');

    count = 3;
    await tick(7);
    expect(bell().textContent).toBe('3');
  });
});

describe('polling', () => {
  it('polls the count every interval while visible and not the list', async () => {
    mount();
    await settle();
    await tick(7);
    await tick(7);

    expect(calls).toEqual([
      'GET /lathe/api/notifications/count',
      'GET /lathe/api/notifications/count',
      'GET /lathe/api/notifications/count',
    ]);
  });

  it('shows no toast when a count poll fails with a server error', async () => {
    vi.mocked(fetch).mockImplementation(() => reply({ message: 'Server Error' }, 500));
    mount();
    await settle();
    await tick(7);

    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('does not poll while the tab is hidden', async () => {
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    mount();
    await tick(30);

    expect(calls).toEqual([]);
    state.mockReturnValue('visible');
    await tick(7);
    expect(calls).toEqual(['GET /lathe/api/notifications/count']);
  });

  it('loads the list when the count rises', async () => {
    mount();
    await settle();
    count = 1;
    list = [item('a', 'Export ready')];
    await tick(7);

    expect(calls).toEqual([
      'GET /lathe/api/notifications/count',
      'GET /lathe/api/notifications/count',
      'GET /lathe/api/notifications',
    ]);
  });
});

describe('panel', () => {
  it('toggles with n and loads the list on open', async () => {
    list = [item('a', 'Export ready')];
    count = 1;
    mount();
    await settle();

    expect(screen.queryByRole('dialog')).toBeNull();
    await openPanel();
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeTruthy();
    expect(calls).toContain('GET /lathe/api/notifications');

    fireEvent.keyDown(document.body, { key: 'n' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists message, body, relative time and action links', async () => {
    list = [
      item('a', 'Export ready', {
        actions: [
          { text: 'Download', url: '/lathe/exports/1', icon: null, style: 'button', openInNewTab: true },
          { text: 'Open', url: '/lathe/runs/1', icon: null, style: 'link', openInNewTab: false },
        ],
      }),
    ];
    count = 1;
    mount();
    await openPanel();
    const panel = within(screen.getByRole('dialog'));

    expect(panel.getByText('Export ready')).toBeTruthy();
    expect(panel.getByText('Export ready body')).toBeTruthy();
    expect(panel.getByText('5 minutes ago')).toBeTruthy();
    const download = panel.getByRole('link', { name: 'Download' });
    expect(download.getAttribute('href')).toBe('/lathe/exports/1');
    expect(download.getAttribute('target')).toBe('_blank');
    expect(panel.getByRole('link', { name: 'Open' }).getAttribute('target')).toBeNull();
  });

  it('marks read, marks unread and deletes through their endpoints', async () => {
    list = [item('a', 'Unread one'), item('b', 'Read one', { readAt: '2026-10-14T10:01:00+00:00' })];
    count = 1;
    mount();
    await openPanel();
    calls.length = 0;
    const panel = within(screen.getByRole('dialog'));

    fireEvent.click(panel.getByRole('button', { name: 'Mark as read' }));
    await settle();
    fireEvent.click(panel.getByRole('button', { name: 'Mark as unread' }));
    await settle();
    fireEvent.click(panel.getAllByRole('button', { name: 'Delete' })[0] as HTMLElement);
    await settle();

    expect(calls.filter((call) => !call.startsWith('GET'))).toEqual([
      'PUT /lathe/api/notifications/a',
      'POST /lathe/api/notifications/b/unread',
      'DELETE /lathe/api/notifications/a',
    ]);
  });

  it('disables Mark all as read at zero unread and calls it otherwise', async () => {
    list = [item('b', 'Read one', { readAt: '2026-10-14T10:01:00+00:00' })];
    mount();
    await openPanel();

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark all as read' }).disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: 'n' });

    list = [item('a', 'Unread one')];
    await openPanel();
    const markAll = screen.getByRole<HTMLButtonElement>('button', { name: 'Mark all as read' });
    expect(markAll.disabled).toBe(false);
    fireEvent.click(markAll);
    await settle();

    expect(calls).toContain('POST /lathe/api/notifications/mark-all-read');
  });

  it('deletes all and shows the empty state', async () => {
    list = [item('a', 'One')];
    count = 1;
    mount();
    await openPanel();

    list = [];
    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    await settle();

    expect(calls).toContain('DELETE /lathe/api/notifications');
    expect(screen.getByText('No notifications')).toBeTruthy();
  });
});

describe('a new notification', () => {
  it('shows no toast on the first load', async () => {
    count = 4;
    list = [item('a', 'Old')];
    mount();
    await settle();

    expect(__panel.toasts.get()).toEqual([]);
  });

  it('lights the bell and adds no toast', async () => {
    mount();
    await settle();
    count = 1;
    list = [item('a', 'Export ready', { duration: 9000 })];
    await tick(7);

    expect(__panel.toasts.get()).toEqual([]);
    expect(bell().querySelector('[data-testid="unread-dot"]')?.className).toContain('bg-brand');
  });

  it('shows two notifications from one poll tick, newest first, and no toast', async () => {
    mount();
    await settle();
    count = 2;
    list = [
      item('b', 'Second', { createdAt: '2020-10-14T10:00:01+00:00' }),
      item('a', 'First', { createdAt: '2020-10-14T10:00:00+00:00' }),
    ];
    await tick(7);
    await openPanel();
    const messages = within(screen.getByRole('dialog')).getAllByText(/^(First|Second)$/);

    expect(messages.map((node) => node.textContent)).toEqual(['Second', 'First']);
    expect(__panel.toasts.get()).toEqual([]);
  });

  it('shows no toast while the panel is open', async () => {
    mount();
    await settle();
    await openPanel();
    count = 1;
    list = [item('a', 'New')];
    await tick(7);

    expect(__panel.toasts.get()).toEqual([]);
  });
});

describe('grouping and buttons', () => {
  it('lists today under Today and older under Earlier', async () => {
    list = [item('a', 'Fresh', { createdAt: new Date().toISOString() }), item('b', 'Stale')];
    count = 2;
    mount();
    await openPanel();
    const panel = within(screen.getByRole('dialog'));
    const under = (name: string) => within(panel.getByRole('heading', { name }).parentElement as HTMLElement);

    expect(under('Today').getByText('Fresh')).toBeTruthy();
    expect(under('Today').queryByText('Stale')).toBeNull();
    expect(under('Earlier').getByText('Stale')).toBeTruthy();
  });

  it('marks the item read when its Download button is used', async () => {
    list = [
      item('a', 'Export ready', {
        actions: [{ text: 'Download', url: '/lathe/exports/1', icon: null, style: 'button', openInNewTab: true }],
      }),
    ];
    count = 1;
    mount();
    await openPanel();
    calls.length = 0;
    list = [{ ...(list[0] as ReturnType<typeof item>), readAt: '2026-10-14T10:01:00+00:00' }];

    expect(within(screen.getByRole('dialog')).getByRole('link', { name: 'Download' }).classList.contains('cn-button-variant-outline')).toBe(true);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Download' }));
    await settle();

    expect(calls).toContain('PUT /lathe/api/notifications/a');
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as unread' })).toBeTruthy();
  });

  it('clears the dot with Mark all as read', async () => {
    list = [item('a', 'One')];
    count = 1;
    mount();
    await settle();
    await openPanel();
    expect(bell().querySelector('[data-testid="unread-dot"]')).not.toBeNull();

    list = [item('a', 'One', { readAt: '2026-10-14T10:01:00+00:00' })];
    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await settle();

    expect(calls).toContain('POST /lathe/api/notifications/mark-all-read');
    expect(bell().querySelector('[data-testid="unread-dot"]')).toBeNull();
  });

  it('opens above the page with the focus in it, and Escape gives the focus back to the bell', async () => {
    mount();
    bell().focus();
    fireEvent.click(bell());
    await settle();
    const dialog = screen.getByRole('dialog', { name: 'Notifications' });

    // On the body, out of the sticky header's layer, so nothing on the page paints over it.
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await settle();

    expect(screen.queryByRole('dialog', { name: 'Notifications' })).toBeNull();
    expect(document.activeElement).toBe(bell());
  });

  it('reads No notifications when empty', async () => {
    mount();
    await openPanel();

    expect(within(screen.getByRole('dialog')).getByText('No notifications')).toBeTruthy();
    expect(within(screen.getByRole('dialog')).getByText('Exports, imports and long actions report here when they finish.')).toBeTruthy();
    expect(within(screen.getByRole('dialog')).getByText('No notifications').closest('.cn-empty')).not.toBeNull();
  });

  it("draws the panel as the style's popover", async () => {
    mount();
    await openPanel();

    expect(screen.getByRole('dialog', { name: 'Notifications' }).classList).toContain('cn-popover-content');
  });

  it('marks each unread notification with a brand dot and leaves a read one plain', async () => {
    list = [item('a', 'Fresh'), item('b', 'Seen', { readAt: '2026-10-18T10:00:00.000Z' })];
    count = 1;
    mount();
    await openPanel();
    const row = (text: string) => within(screen.getByRole('dialog')).getByText(text).closest('li') as HTMLElement;

    expect(row('Fresh').querySelector('[data-unread-dot]')?.className).toContain('bg-brand');
    expect(row('Seen').querySelector('[data-unread-dot]')).toBeNull();
  });
});

describe('notifications.enabled', () => {
  const dashboard = { dashboard: { uriKey: 'main', name: 'Dashboard', description: null, icon: null, showRefreshButton: false, ranges: [], range: null }, widgets: [] };

  it('mounts no bell and sends no request when off', async () => {
    renderPage('Dashboard', dashboard, { shared: { notifications: { enabled: false, pollingInterval: 7, showUnreadCount: false } } });
    await tick(30);

    expect(screen.queryByRole('button', { name: /Notifications/ })).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('mounts the bell in the header when on', async () => {
    count = 1;
    renderPage('Dashboard', dashboard, { shared: { notifications: { enabled: true, pollingInterval: 7, showUnreadCount: true } } });
    await settle();
    await settle();

    expect(within(screen.getByRole('banner')).getByRole('button', { name: /Notifications/ }).textContent).toBe('1');
  });
});
