import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DetailField, FormField, IndexField } from '../fields/registry';
import type { FieldSchema } from '../fields/types';
import { renderPage } from './support';

function schema(component: string, overrides: Partial<FieldSchema> = {}): FieldSchema {
  return {
    key: 'reorder_level',
    attribute: 'reorder_level',
    label: 'Reorder level',
    component,
    sortable: false,
    computed: false,
    nullable: false,
    stacked: false,
    fullWidth: false,
    columnSpan: null,
    indexWidth: null,
    borderless: false,
    compact: false,
    textAlign: 'right',
    placeholder: null,
    help: null,
    helpWidth: null,
    wrapping: false,
    section: null,
    autocomplete: null,
    meta: {},
    prefix: null,
    suffix: null,
    ...overrides,
  };
}

function renderForm(field: FieldSchema, value: unknown, onChange: (value: unknown) => void = () => undefined) {
  return render(
    <div dir="rtl">
      <label htmlFor="level">Reorder level</label>
      <FormField field={{ ...field, value }} value={value} onChange={onChange} id="level" describedBy={undefined} invalid={false} disabled={false} />
    </div>,
  ).container;
}

/** A class that pins a side of the screen: the affix must use start and end. */
const physical = /(?:^|:)(?:-?[mp][lr]-|-?(?:left|right)-|text-(?:left|right)$|rounded-[lr]-)/;

describe('affix on a number input', () => {
  const field = schema('number-field', { min: 0, max: 10, step: 1, suffix: 'units' });

  it('draws the suffix inside the input border, after the input', () => {
    renderForm(field, 4);
    const input = screen.getByLabelText<HTMLInputElement>('Reorder level');
    const suffix = screen.getByText('units');
    const box = input.parentElement;

    expect(suffix.parentElement).toBe(box);
    expect(input.compareDocumentPosition(suffix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Nova's inputs are 32 px on a card background, 44 px in a phone form; a box of its own size and
  // colours stood 36 px beside them. The style's input-group rules draw it as the style draws an input.
  it("takes the style's input-group look, so it matches the inputs beside it", () => {
    renderForm(schema('number-field', { suffix: '%', prefix: '~' }), 15);
    const input = screen.getByLabelText('Reorder level');
    const box = input.parentElement;

    expect(box?.classList).toContain('cn-input-group');
    expect(box?.className).not.toMatch(/(?:^|\s)(?:h-\d|border-input|bg-|shadow-|rounded-)/);
    expect(input.dataset.slot).toBe('input-group-control');
    expect(input.classList).toContain('cn-input-group-input');
    expect(screen.getByText('~').classList).toContain('cn-input-group-addon-align-inline-start');
    expect(screen.getByText('%').classList).toContain('cn-input-group-addon-align-inline-end');
    // The style trims the input's padding on the side of an addon through its data-align.
    expect(screen.getByText('~').dataset.align).toBe('inline-start');
    expect(screen.getByText('%').dataset.align).toBe('inline-end');
  });

  it('leaves an input with no affix as the plain input', () => {
    renderForm(schema('number-field'), 4);

    expect(screen.getByLabelText('Reorder level').dataset.slot).toBe('input');
  });

  it('uses only logical spacing, so a right-to-left page puts the suffix on the left', () => {
    renderForm(field, 4);
    const suffix = screen.getByText('units');
    const classes = [...suffix.classList, ...(suffix.parentElement?.classList ?? [])];

    expect(suffix.closest('[dir="rtl"]')).not.toBeNull();
    expect(suffix.className).toMatch(/inline-end/);
    expect(classes.filter((name) => physical.test(name))).toEqual([]);
  });

  it('sends the typed number without the suffix', () => {
    const onChange = vi.fn();
    renderForm(field, 4, onChange);

    fireEvent.change(screen.getByLabelText('Reorder level'), { target: { value: '7' } });

    expect(onChange).toHaveBeenCalledWith('7');
    expect(screen.getByLabelText<HTMLInputElement>('Reorder level').value).toBe('4');
  });

  it('draws the percent sign after Discount and a prefix before the input', () => {
    renderForm(schema('number-field', { suffix: '%', prefix: '~' }), 15);
    const input = screen.getByLabelText('Reorder level');

    expect(input.compareDocumentPosition(screen.getByText('%')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(input.compareDocumentPosition(screen.getByText('~')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.getByText('~').className).toMatch(/inline-start/);
  });

  it('draws no wrapper for a field with no affix', () => {
    const container = renderForm(schema('number-field'), 4);

    expect(container.querySelector('[data-slot="affixed"]')).toBeNull();
    expect(screen.getByLabelText('Reorder level').parentElement?.dir).toBe('rtl');
  });
});

describe('affix on a text input', () => {
  it('draws it inside the box for a plain text input and not for a textarea', () => {
    renderForm(schema('text-field', { suffix: 'kg' }), '4');
    expect(screen.getByLabelText('Reorder level').parentElement).toBe(screen.getByText('kg').parentElement);
  });

  it('ignores it on a textarea', () => {
    const container = renderForm(schema('textarea-field', { suffix: 'kg' }), '4');

    expect(container.querySelector('[data-slot="affixed"]')).toBeNull();
    expect(screen.queryByText('kg')).toBeNull();
  });
});

describe('affix beside a value', () => {
  const index = (field: FieldSchema, value: unknown, display = String(value)) => render(<IndexField field={field} cell={{ value, display }} />).container.textContent;
  const detail = (field: FieldSchema, value: unknown, display = String(value)) => render(<DetailField field={{ ...field, value, display }} />).container.textContent;

  it('reads the value, a space, then the suffix, on index and detail', () => {
    expect(index(schema('number-field', { suffix: 'units' }), 4)).toBe('4 units');
    expect(detail(schema('number-field', { suffix: '%' }), 15)).toBe('15 %');
    expect(index(schema('text-field', { suffix: 'kg' }), '4')).toBe('4 kg');
    expect(detail(schema('text-field', { suffix: 'kg' }), '4')).toBe('4 kg');
  });

  it('reads the prefix, a space, then the value', () => {
    expect(index(schema('number-field', { prefix: '~' }), 4)).toBe('~ 4');
    expect(detail(schema('text-field', { prefix: '$', suffix: 'net' }), '4')).toBe('$ 4 net');
  });

  it('reads as before with no affix, and adds none to an empty value', () => {
    expect(index(schema('number-field'), 4)).toBe('4');
    expect(index(schema('text-field', { suffix: 'kg' }), null, '')).toBe('');
  });
});

describe('the Product pages', () => {
  const resource = { uriKey: 'products', label: 'Products', singularLabel: 'Product', abilities: { create: true } };
  const level = schema('number-field', { min: 0, max: 10, step: 1, suffix: 'units' });
  const discount = schema('number-field', { key: 'discount', attribute: 'discount', label: 'Discount', min: 0, max: 100, step: 1, suffix: '%' });
  const layout = [
    { type: 'panel' as const, attribute: 'details', name: 'Details', fields: ['reorder_level', 'discount'], toolbar: true, collapsible: false, collapsed: false, hideHeading: false, headingInCard: false, help: null, limit: null, columns: null, columnSpan: null, borderless: false },
  ];

  it('reads 4 units and 15 % on the record page', () => {
    renderPage('Resources/Detail', {
      resource,
      breadcrumbs: [],
      record: {
        id: 7,
        title: 'Desk',
        subtitle: '',
        avatar: null,
        fields: [
          { ...level, value: 4, display: '4' },
          { ...discount, value: 15, display: '15' },
        ],
        layout,
        abilities: { view: true, update: true, delete: false, replicate: false, restore: false, forceDelete: false },
        trashed: false,
      },
    });

    expect(screen.getByText('4 units')).toBeTruthy();
    expect(screen.getByText('15 %')).toBeTruthy();
  });

  it('draws units and % inside the inputs on the edit form', () => {
    renderPage('Resources/Form', {
      resource,
      mode: 'update',
      id: 7,
      title: 'Desk',
      breadcrumbs: [],
      form: { fields: [{ ...level, value: 4 }, { ...discount, value: 15 }], layout, updatedAt: '2026-10-14T09:00:00.000Z' },
      submitLabel: 'Update Product',
    });

    expect(screen.getByLabelText('Reorder level').parentElement).toBe(screen.getByText('units').parentElement);
    expect(screen.getByLabelText('Discount').parentElement).toBe(screen.getByText('%').parentElement);
  });
});
