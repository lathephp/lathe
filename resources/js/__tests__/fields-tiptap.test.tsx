import type { SafeHtml } from '@lathephp/core';
import type { Editor } from '@tiptap/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DetailField, FormField, registries } from '../fields/registry';
import { extensions } from '../fields/rich/TiptapEditor';
import type { FieldSchema } from '../fields/types';
import { renderPage } from './support';

afterEach(() => {
  vi.restoreAllMocks();
});

function schema(overrides: Partial<FieldSchema> = {}): FieldSchema {
  return {
    key: 'body',
    attribute: 'body',
    label: 'Body',
    component: 'tiptap-field',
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

const html = (value: string) => ({ __html: value }) as unknown as SafeHtml;

function renderDetail(value: unknown, display: string) {
  return render(<DetailField field={{ ...schema(), value, display }} />).container;
}

function renderForm(value: unknown, onChange: (value: unknown) => void = () => undefined, overrides: Partial<FieldSchema> = {}) {
  return render(<FormField field={{ ...schema(overrides), value }} value={value} onChange={onChange} id="field-body" describedBy={undefined} invalid={false} disabled={false} />);
}

const six = ['bold', 'italic', 'strike', 'link', 'orderedList', 'blockquote'];
const buttonNames = () => within(screen.getByRole('toolbar', { name: 'Formatting' })).getAllByRole('button').map((button) => button.getAttribute('aria-label'));

/** Select the first word of the editor's text and click the toolbar button. */
async function selectWord(html: string, toolbar: string[] = six) {
  const onChange = vi.fn();
  renderForm(html, onChange, { toolbar });
  const { editor } = await editorOf();
  act(() => {
    editor.commands.setTextSelection({ from: 1, to: 5 });
  });

  return onChange;
}

/** The lazy editor once its chunk has loaded. */
async function editorOf() {
  const element = await screen.findByRole('textbox', { name: 'Body' });

  return { element, editor: (element as HTMLElement & { editor: Editor }).editor };
}

describe('tiptap-field', () => {
  it('has a detail and a form renderer and none on the index', () => {
    expect([registries.index.has('tiptap-field'), registries.detail.has('tiptap-field'), registries.form.has('tiptap-field')]).toEqual([false, true, true]);
  });

  it('rich_text_editor_registers_each_extension_once', async () => {
    const warn = vi.spyOn(console, 'warn');
    const seen: { editor: Editor; names: string[] }[] = [];
    const remember = (editor: Editor) => {
      seen.push({ editor, names: editor.extensionManager.extensions.map((extension) => extension.name) });
    };

    const first = renderForm('<p>one</p>');
    remember((await editorOf()).editor);
    first.rerender(<FormField field={{ ...schema(), value: '<p>one</p>' }} value="<p>one</p>" onChange={() => undefined} id="field-body" describedBy={undefined} invalid={false} disabled={false} />);
    remember((await editorOf()).editor);
    first.unmount();
    renderForm('<p>two</p>');
    remember((await editorOf()).editor);

    for (const { editor, names } of seen) {
      expect(names.length).toBe(new Set(names).size);
      expect([names.filter((name) => name === 'link').length, names.filter((name) => name === 'image').length]).toEqual([1, 1]);
      // The module builds its list once and every editor shares it.
      expect(editor.options.extensions).toBe(extensions);
    }
    // A re-render keeps its editor; a new mount makes a new one.
    expect([seen[0]?.editor === seen[1]?.editor, seen[1]?.editor === seen[2]?.editor]).toEqual([true, false]);
    expect(warn.mock.calls.flat().join(' ')).not.toContain('Duplicate extension');
  });

  it('frames the toolbar row and the text in one box, the toolbar on the muted ground', async () => {
    renderForm('<p>one</p>');
    await editorOf();
    const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });

    expect(toolbar.className).toContain('bg-muted');
    expect(toolbar.parentElement?.className).toContain('rounded-(--lathe-card-radius) border');
  });

  it('renders the sanitized detail value with the prose class', () => {
    const container = renderDetail(html('<p>Hi</p><img src="x">'), 'Hi');

    expect(container.querySelector('.prose')?.innerHTML).toBe('<p>Hi</p><img src="x">');
    expect(container.querySelector('img')?.getAttribute('onerror')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show Content' })).toBeNull();
  });

  it('collapses a value over 10 lines behind Show Content', () => {
    const lines = Array.from({ length: 11 }, (_, index) => `line ${String(index + 1)}`);
    renderDetail(html(lines.map((line) => `<p>${line}</p>`).join('')), lines.join('\n'));

    fireEvent.click(screen.getByRole('button', { name: 'Show Content' }));

    expect(screen.getByRole('button', { name: 'Hide Content' })).toBeDefined();
  });

  it('shows the four values on detail and in the editor', async () => {
    expect(renderDetail(5, '5').textContent).toBe('5');
    expect(renderDetail('x', 'x').textContent).toBe('x');
    expect(renderDetail(true, 'Yes').textContent).toBe('Yes');
    expect(renderDetail(null, '').textContent).toBe('—');

    for (const [value, shown] of [
      [5, '5'],
      ['x', 'x'],
      [true, 'true'],
      [null, ''],
    ] as const) {
      const { unmount } = renderForm(value);
      const { element } = await editorOf();
      expect([element.id, element.getAttribute('contenteditable'), element.textContent]).toEqual(['field-body', 'true', shown]);
      unmount();
    }

    const onChange = vi.fn();
    renderForm('<p>old</p>', onChange);
    await editorOf();
    fireEvent.click(screen.getByRole('button', { name: 'Horizontal rule' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith('<hr><p>old</p>');
    });
  });

  it('draws the buttons the field asks for, in its order, and today four without a list', async () => {
    renderForm('<p>one</p>', () => undefined, { toolbar: six });
    await editorOf();

    expect(buttonNames()).toEqual(['Bold', 'Italic', 'Strike', 'Link', 'Numbered list', 'Quote']);
  });

  it('draws bold, italic, bulleted list and horizontal rule when the field names none', async () => {
    renderForm('<p>one</p>', () => undefined, { toolbar: null });
    await editorOf();

    expect(buttonNames()).toEqual(['Bold', 'Italic', 'Bulleted list', 'Horizontal rule']);
  });

  it('draws any of the twelve buttons by name', async () => {
    const all = ['bold', 'italic', 'strike', 'underline', 'link', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'horizontalRule', 'undo', 'redo'];
    renderForm('<p>one</p>', () => undefined, { toolbar: all });
    await editorOf();

    expect(buttonNames()).toEqual(['Bold', 'Italic', 'Strike', 'Underline', 'Link', 'Bulleted list', 'Numbered list', 'Quote', 'Code block', 'Horizontal rule', 'Undo', 'Redo']);
  });

  it.each([
    ['Strike', '<s>word</s> two'],
    ['Numbered list', '<ol><li><p>word two</p></li></ol>'],
    ['Quote', '<blockquote><p>word two</p></blockquote>'],
  ])('%s wraps the selected text', async (name, expected) => {
    const onChange = await selectWord('<p>word two</p>');
    fireEvent.click(screen.getByRole('button', { name }));

    await waitFor(() => {
      // The editor adds an empty paragraph after a list or a quote, so the value holds the block, not equals it.
      expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining(expected));
    });
  });

  it('sets a link from the dialog and does not submit the record form on Enter', async () => {
    const submitted = vi.fn((event: React.SyntheticEvent) => {
      event.preventDefault();
    });
    const onChange = vi.fn();
    render(
      <form onSubmit={submitted}>
        <FormField field={{ ...schema({ toolbar: six }), value: '<p>word two</p>' }} value="<p>word two</p>" onChange={onChange} id="field-body" describedBy={undefined} invalid={false} disabled={false} />
      </form>,
    );
    const { editor } = await editorOf();
    act(() => {
      editor.commands.setTextSelection({ from: 1, to: 5 });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const input = screen.getByRole('textbox', { name: 'Web address' });
    fireEvent.change(input, { target: { value: 'https://example.test' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith('<p><a target="_blank" rel="noopener noreferrer nofollow" href="https://example.test">word</a> two</p>');
    });
    expect(submitted).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sets the link with the Apply button', async () => {
    const onChange = await selectWord('<p>word two</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Web address' }), { target: { value: 'mailto:a@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith(expect.stringContaining('href="mailto:a@example.test">word</a>'));
    });
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', 'example.test/x', ''])('refuses %j with a message and sets nothing', async (address) => {
    const onChange = await selectWord('<p>word two</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Web address' }), { target: { value: address } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(screen.getByText('Enter a web address, such as https://example.test')).toBeDefined();
    expect(screen.getByRole('dialog')).toBeDefined();
    expect(onChange.mock.calls.flat().join(' ')).not.toContain('href');
  });

  it('prefills the address of a link and Remove link unlinks it', async () => {
    const onChange = await selectWord('<p><a href="https://example.test">word</a> two</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Web address' }).value).toBe('https://example.test');

    fireEvent.click(screen.getByRole('button', { name: 'Remove link' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith('<p>word two</p>');
    });
  });

  it('offers no Remove link on text that is not a link, and Cancel changes nothing', async () => {
    const onChange = await selectWord('<p>word two</p>');
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    expect(screen.queryByRole('button', { name: 'Remove link' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows the field toolbar on the record form page', async () => {
    renderPage('Resources/Form', {
      resource: { uriKey: 'posts', label: 'Posts', singularLabel: 'Post', abilities: { update: true } },
      mode: 'update',
      id: '1',
      title: 'Edit Post',
      breadcrumbs: [],
      form: {
        fields: [{ ...schema({ toolbar: six }), value: '<p>one</p>' }],
        layout: [{ type: 'panel', attribute: 'details', name: 'Details', fields: ['body'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false }],
      },
      submitLabel: 'Update Post',
    });
    await screen.findByRole('toolbar', { name: 'Formatting' });

    expect(buttonNames()).toEqual(['Bold', 'Italic', 'Strike', 'Link', 'Numbered list', 'Quote']);
  });
});
