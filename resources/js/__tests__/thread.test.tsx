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

/** Answers the thread's pages by URL and records each URL asked for. */
function answer(pages: Record<string, { entries: ThreadEntry[]; hasEarlier: boolean }>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = pages[url] ?? { entries: [], hasEarlier: false };

    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  });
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

  it('reads an empty thread as no comments yet', async () => {
    answer({});
    renderProduct();

    expect(await screen.findByText('No comments yet')).toBeTruthy();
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
});
