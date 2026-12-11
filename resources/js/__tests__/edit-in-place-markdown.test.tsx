import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { indexTable, renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

const body = {
  key: 'body', attribute: 'body', label: 'Body', component: 'markdown-field', sortable: false, computed: false, nullable: false, stacked: false, fullWidth: false, columnSpan: null, indexWidth: null,
  borderless: false, compact: false, textAlign: 'left', placeholder: null, help: null, helpWidth: null, wrapping: false, section: null, autocomplete: null, meta: {}, value: '# Notes',
};
const layout = [
  { type: 'panel', attribute: 'details', name: 'Details', fields: ['body'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false },
];

// A list page holds no form's mode or id, so the overlay's editor must not read them from the page.
it('previews Markdown in the edit dialog through the record it edits', async () => {
  const urls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    urls.push(url);
    const reply = url.endsWith('/update-fields') ? { fields: [body], layout, updatedAt: null } : { preview: { __html: '<h1>Notes</h1>' } };

    return Promise.resolve(new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } }));
  });
  renderPage(
    'Resources/Index',
    {
      resource: { uriKey: 'posts', label: 'Posts', singularLabel: 'Post', perPageOptions: [25], abilities: { create: false }, definition: { debounce: 0.5, paginationType: 'links', clickAction: 'detail', polling: null, showPollingToggle: false, tableStyle: 'default', showColumnBorders: false, softDeletes: false, savedTabs: false, editIn: 'modal' } },
      table: indexTable('posts'),
      state: { page: 1, perPage: 25, hasMorePages: false },
    },
    { url: '/lathe/resources/posts' },
  );

  fireEvent.click(screen.getByRole('link', { name: 'Edit Release notes' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(await within(dialog).findByRole('tab', { name: 'Preview' }));

  await waitFor(() => {
    expect(urls).toContain('/lathe/api/resources/posts/2/field/body/preview');
  });
});
