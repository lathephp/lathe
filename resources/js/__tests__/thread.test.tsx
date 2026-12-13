import { queryClient } from '@lathephp/core';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LayoutBlock } from '../fields/types';
import type { ThreadEntry } from '../relations/Thread';
import { renderPage } from './support';

afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
});

const resource = { uriKey: 'products', label: 'Products', singularLabel: 'Product', abilities: { create: true } };

const commentsField = {
  key: 'comments',
  attribute: 'comments',
  label: 'Comments',
  component: 'morph-many-field',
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
  collapsible: false,
  collapsed: false,
  perPageOptions: null,
  withCount: false,
  kind: 'morphMany',
  relationship: 'comments',
  resource: 'comments',
  singularLabel: 'Comment',
  pluralLabel: 'Comments',
  thread: { author: 'user' },
};

const block = { type: 'relation-field', key: 'comments', field: commentsField } as LayoutBlock;

function entry(id: number, name: string, body: string, human = '2 hours ago'): ThreadEntry {
  const initials = name
    .split(' ')
    .map((word) => word[0])
    .join('');

  return {
    id,
    author: { name, avatar: { url: null, initials } },
    createdAt: '2026-12-14T08:00:00+00:00',
    createdAtHuman: human,
    fields: [{ ...commentsField, key: 'body', attribute: 'body', label: 'Body', component: 'textarea-field', value: body, display: body } as unknown as ThreadEntry['fields'][number]],
    abilities: { delete: false },
  };
}

function own(base: ThreadEntry): ThreadEntry {
  return { ...base, abilities: { delete: true } };
}

const panel = { type: 'panel', fields: [] as string[], toolbar: false, collapsible: false, collapsed: false, hideHeading: true, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false };

// The Comment create form under via: the Commentable field comes locked to the product.
const creation = {
  fields: [
    { ...commentsField, key: 'commentable', attribute: 'commentable', label: 'Commentable', component: 'morph-to-field', readonly: true, value: { type: 'products', id: 1, display: 'Lamp' } },
    { ...commentsField, key: 'body', attribute: 'body', label: 'Body', component: 'textarea-field', required: true, value: '' },
  ],
  defaults: {},
  borderless: false,
  layout: [{ ...panel, attribute: 'details', name: 'Details', fields: ['commentable', 'body'] }],
};

/**
 * Answers the thread's pages by URL, the create form and the relate flags, and each write by
 * `writes`; records every request as "METHOD url".
 */
function answer(pages: Record<string, { entries: ThreadEntry[]; hasEarlier: boolean }>, { add = true, writes = () => new Response(JSON.stringify({ id: 99, redirect: '/lathe/resources/comments/99' }), { status: 201 }) }: { add?: boolean; writes?: () => Response } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (init?.method === 'POST' || init?.method === 'DELETE') {
      return Promise.resolve(writes());
    }

    const body = url.includes('/relate-authorization')
      ? { comments: { add, attach: false, attachAny: false, detach: false } }
      : url.includes('/creation-fields')
        ? creation
        : (pages[url] ?? { entries: [], hasEarlier: false });

    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
}

function requests(fetch: ReturnType<typeof answer>): string[] {
  return fetch.mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${typeof input === 'string' ? input : ''}`);
}

function renderProduct() {
  return renderPage('Resources/Detail', {
    resource,
    record: { id: 1, title: 'Lamp', subtitle: '', avatar: null, fields: [], layout: [block], abilities: { view: true, update: false, delete: false, replicate: false, restore: false, forceDelete: false }, trashed: false },
    breadcrumbs: [],
  });
}

describe('thread', () => {
  it('reads each comment with its author, initials and time, oldest first', async () => {
    answer({ '/lathe/api/resources/products/1/comments': { entries: [entry(1, 'Admin User', 'First'), entry(2, 'Editor User', 'Second', '1 hour ago')], hasEarlier: false } });
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });
    const items = await within(thread).findAllByRole('listitem');

    expect(items.map((item) => item.textContent)).toEqual(['AUAdmin User2 hours agoFirst', 'EUEditor User1 hour agoSecond']);
    expect(within(items[0] as HTMLElement).getByText('2 hours ago').getAttribute('title')).toMatch(/2026/);
    expect(within(thread).queryByRole('button', { name: 'Show earlier' })).toBeNull();
    expect(within(thread).queryByRole('link', { name: /Create/ })).toBeNull();
  });

  it('shows a body with a script tag as text', async () => {
    answer({ '/lathe/api/resources/products/1/comments': { entries: [entry(1, 'Admin User', '<script>alert(1)</script>')], hasEarlier: false } });
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });

    expect(await within(thread).findByText('<script>alert(1)</script>')).toBeTruthy();
    expect(thread.querySelector('script')).toBeNull();
  });

  it('reads an empty thread as no comments yet, with the composer under it and no Create', async () => {
    answer({});
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });

    expect(await within(thread).findByText('No comments yet')).toBeTruthy();
    expect(await within(thread).findByRole('button', { name: 'Send' })).toBeTruthy();
    expect(within(thread).queryByRole('link', { name: /Create/ })).toBeNull();
    expect(within(thread).queryByRole('button', { name: /Create/ })).toBeNull();
  });

  it('loads the earlier comments before the oldest it shows, once asked', async () => {
    const fetch = answer({
      '/lathe/api/resources/products/1/comments': { entries: [entry(11, 'Admin User', 'Comment 11'), entry(12, 'Admin User', 'Comment 12')], hasEarlier: true },
      '/lathe/api/resources/products/1/comments?before=11': { entries: [entry(9, 'Admin User', 'Comment 9'), entry(10, 'Admin User', 'Comment 10')], hasEarlier: false },
    });
    renderProduct();

    fireEvent.click(await screen.findByRole('button', { name: 'Show earlier' }));

    await waitFor(() => {
      expect(within(screen.getByRole('region', { name: 'Comments' })).getAllByRole('listitem').map((item) => item.textContent.replace(/^.*ago/, ''))).toEqual(['Comment 9', 'Comment 10', 'Comment 11', 'Comment 12']);
    });
    expect(screen.queryByRole('button', { name: 'Show earlier' })).toBeNull();
    expect(fetch.mock.calls.map(([input]) => input)).toContain('/lathe/api/resources/products/1/comments?before=11');
  });

  it('sends a typed comment under its product, shows it at the end and clears the composer', async () => {
    const list = '/lathe/api/resources/products/1/comments';
    const before = { entries: [entry(1, 'Editor User', 'First')], hasEarlier: false };
    const after = { entries: [entry(1, 'Editor User', 'First'), own(entry(99, 'Admin User', 'Restock due Friday', 'just now'))], hasEarlier: false };
    let sent = false;
    const fetch = vi.spyOn(globalThis, 'fetch');
    answer({ [list]: before });
    const fallback = fetch.getMockImplementation();
    fetch.mockImplementation((input, init) => {
      if (init?.method === 'POST') {
        sent = true;
      }

      return input === list && sent ? Promise.resolve(new Response(JSON.stringify(after), { status: 200 })) : (fallback as typeof globalThis.fetch)(input, init);
    });
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });
    const body = await within(thread).findByLabelText(/Body/);
    const send = within(thread).getByRole('button', { name: 'Send' });

    // The parent comes locked from the via, so the composer does not show it.
    expect(within(thread).queryByLabelText(/Commentable/)).toBeNull();
    expect(body.closest('form')?.hasAttribute('data-lathe-form')).toBe(true);
    expect(send).toHaveProperty('disabled', true);

    fireEvent.change(body, { target: { value: 'Restock due Friday' } });
    expect(send).toHaveProperty('disabled', false);
    fireEvent.click(send);

    expect(await within(thread).findByText('Restock due Friday')).toBeTruthy();
    expect(requests(fetch)).toContain('POST /lathe/api/resources/comments?via=products%2F1%2Fcomments');
    expect(JSON.parse(fetch.mock.calls.find(([, init]) => init?.method === 'POST')?.[1]?.body as string)).toMatchObject({ body: 'Restock due Friday' });
    await waitFor(() => {
      expect(within(thread).getByLabelText<HTMLTextAreaElement>(/Body/).value).toBe('');
    });
  });

  it('shows no composer to a user who may not add to the relation', async () => {
    answer({ '/lathe/api/resources/products/1/comments': { entries: [entry(1, 'Admin User', 'First')], hasEarlier: false } }, { add: false });
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });
    await within(thread).findByText('First');

    expect(within(thread).queryByRole('button', { name: 'Send' })).toBeNull();
  });

  it('offers Delete only on the comments the user may delete, and deletes after a confirm', async () => {
    const fetch = answer({ '/lathe/api/resources/products/1/comments': { entries: [entry(1, 'Admin User', 'Theirs'), own(entry(2, 'Editor User', 'Mine'))], hasEarlier: false } });
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });
    const [theirs, mine] = await within(thread).findAllByRole('listitem');

    expect(within(theirs as HTMLElement).queryByRole('button', { name: 'Delete' })).toBeNull();

    fireEvent.click(within(mine as HTMLElement).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(requests(fetch)).toContain('DELETE /lathe/api/resources/comments/2');
    });
  });

  it('keeps every shown comment once after Show earlier, a send and a delete', async () => {
    const list = '/lathe/api/resources/products/1/comments';
    const at = (i: number) => `2026-12-14T08:${String(i).padStart(2, '0')}:00+00:00`;
    const numbered = (i: number) => ({ ...own(entry(i, 'Admin User', `Comment ${String(i)}`)), createdAt: at(i) });
    const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, k) => numbered(from + k));
    // The server's newest 4 move on as comments come and go; 1 and 2 wait behind Show earlier.
    let latest = { entries: range(3, 6), hasEarlier: true };
    const fetch = vi.spyOn(globalThis, 'fetch');
    answer({});
    const fallback = fetch.getMockImplementation() as typeof globalThis.fetch;
    fetch.mockImplementation((input, init) => {
      if (init?.method === 'POST') {
        latest = { entries: range(4, 7), hasEarlier: true };

        return Promise.resolve(new Response(JSON.stringify({ id: 7, redirect: '' }), { status: 201 }));
      }

      if (init?.method === 'DELETE') {
        latest = { entries: [...range(3, 4), ...range(6, 7)], hasEarlier: true };

        return Promise.resolve(new Response('{}', { status: 200 }));
      }

      if (input === list) {
        return Promise.resolve(new Response(JSON.stringify(latest), { status: 200 }));
      }

      if (input === `${list}?before=3`) {
        return Promise.resolve(new Response(JSON.stringify({ entries: range(1, 2), hasEarlier: false }), { status: 200 }));
      }

      return fallback(input, init);
    });
    renderProduct();

    const thread = await screen.findByRole('region', { name: 'Comments' });
    const bodies = () => within(thread).getAllByRole('listitem').map((item) => item.textContent.replace(/^.*ago/, '').replace(/Delete$/, ''));

    fireEvent.click(await within(thread).findByRole('button', { name: 'Show earlier' }));
    await within(thread).findByText('Comment 1');

    fireEvent.change(await within(thread).findByLabelText(/Body/), { target: { value: 'Comment 7' } });
    fireEvent.click(within(thread).getByRole('button', { name: 'Send' }));
    await within(thread).findByText('Comment 7');

    expect(bodies()).toEqual(['Comment 1', 'Comment 2', 'Comment 3', 'Comment 4', 'Comment 5', 'Comment 6', 'Comment 7']);

    const fifth = within(thread).getAllByRole('listitem')[4] as HTMLElement;
    fireEvent.click(within(fifth).getByRole('button', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(bodies()).toEqual(['Comment 1', 'Comment 2', 'Comment 3', 'Comment 4', 'Comment 6', 'Comment 7']);
    });
    expect(within(thread).queryByRole('button', { name: 'Show earlier' })).toBeNull();
  });
});
