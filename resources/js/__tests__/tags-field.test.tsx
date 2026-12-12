import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FormField, IndexField } from '../fields/registry';
import { TagsForm } from '../fields/tags/lazy';
import type { FieldSchema } from '../fields/types';

function schema(overrides: Partial<FieldSchema> = {}): FieldSchema {
  return {
    key: 'tags',
    attribute: 'tags',
    label: 'Tags',
    component: 'tags-field',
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

function Harness({ field, onChange, initial = [] }: { field: FieldSchema; onChange: (value: unknown) => void; initial?: unknown }) {
  const [value, setValue] = useState<unknown>(initial);

  return (
    <form>
      <label htmlFor="field-tags">Tags</label>
      <FormField
        field={{ ...field, value }}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        id="field-tags"
        describedBy={undefined}
        invalid={false}
        disabled={false}
      />
    </form>
  );
}

function input(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>('textbox', { name: 'Tags' });
}

function type(text: string): boolean {
  fireEvent.change(input(), { target: { value: text } });

  return fireEvent.keyDown(input(), { key: 'Enter' });
}

function chips(): string[] {
  return screen.queryAllByRole('listitem').map((item) => item.textContent);
}

beforeAll(async () => {
  await TagsForm.preload();
});

describe('tags field', () => {
  it('adds each typed tag on Enter, as a chip and into the value, without submitting', () => {
    const onChange = vi.fn();
    render(<Harness field={schema()} onChange={onChange} />);

    // keyDown answers false once the handler has prevented the default, the form's submit.
    expect(type('late')).toBe(false);
    expect(type('call customer')).toBe(false);

    expect(chips()).toEqual(['late', 'call customer']);
    expect(onChange).toHaveBeenLastCalledWith(['late', 'call customer']);
    expect(input().value).toBe('');
    expect(screen.getByRole('button', { name: 'Remove call customer' })).toBeDefined();
  });

  it('splits a paste or typed text on commas and on the field separator, and keeps a repeated tag once', () => {
    const onChange = vi.fn();
    render(<Harness field={schema({ separator: '|' })} onChange={onChange} />);

    fireEvent.paste(input(), { clipboardData: { getData: () => 'a, b|c' } });
    type('a');
    fireEvent.change(input(), { target: { value: 'd,e' } });

    expect(chips()).toEqual(['a', 'b', 'c', 'd']);
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b', 'c', 'd']);
    expect(input().value).toBe('e');
  });

  it('keeps text typed without Enter as a tag once the input loses focus, as before Run', () => {
    const onChange = vi.fn();
    render(<Harness field={schema()} onChange={onChange} />);

    type('late');
    fireEvent.change(input(), { target: { value: 'call customer' } });
    fireEvent.blur(input());

    expect(chips()).toEqual(['late', 'call customer']);
    expect(onChange).toHaveBeenLastCalledWith(['late', 'call customer']);
    expect(input().value).toBe('');
  });

  // A first tag added on blur, as a click on Run blurs the input, must not push the footer
  // down under the pointer: the chips share the input's row, so the first one adds no height.
  it('draws the chips in the input\'s own wrapping row, not a row above it', () => {
    render(<Harness field={schema()} onChange={vi.fn()} />);

    type('late');

    const row = input().parentElement as HTMLElement;
    expect(row.className).toContain('flex-wrap');
    expect(row.contains(screen.getByRole('listitem'))).toBe(true);
  });

  it('cuts a long tag short inside its row, keeping its remove button and the whole tag as a title', () => {
    render(<Harness field={schema()} onChange={vi.fn()} />);
    const long = 'x'.repeat(300);

    type(long);

    const text = screen.getByTitle(long);
    expect(text.className).toContain('truncate');
    expect(screen.getByRole('listitem').className).toContain('max-w-full');
    expect(screen.getByRole('button', { name: `Remove ${long}` }).className).toContain('shrink-0');
  });

  it('removes the last tag on Backspace in the empty input', () => {
    const onChange = vi.fn();
    render(<Harness field={schema()} onChange={onChange} initial={['red', 'blue']} />);

    fireEvent.keyDown(input(), { key: 'Backspace' });

    expect(chips()).toEqual(['red']);
    expect(onChange).toHaveBeenLastCalledWith(['red']);
  });

  it('removes a tag with its chip button', () => {
    const onChange = vi.fn();
    render(<Harness field={schema()} onChange={onChange} initial={['red', 'blue']} />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove red' }));

    expect(onChange).toHaveBeenLastCalledWith(['blue']);
  });

  it('draws the tags of a cell', () => {
    render(<IndexField field={schema()} cell={{ value: ['red', 'blue'], display: '' }} />);

    expect(screen.getByText('red')).toBeDefined();
    expect(screen.getByText('blue')).toBeDefined();
  });
});
