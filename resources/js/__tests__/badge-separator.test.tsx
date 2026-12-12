import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { registries } from '../fields/registry';
import type { DetailFieldData, FieldSchema } from '../fields/types';

const field = {
  key: 'labels',
  attribute: 'details->labels',
  label: 'Labels',
  component: 'badge-field',
  meta: {},
} as unknown as FieldSchema;

const badges = [
  { display: 'vip', type: 'info' },
  { display: 'wholesale', type: 'info' },
];

function index() {
  const Index = registries.index.get('badge-field');
  if (Index === undefined) throw new Error('no index renderer');
  return Index;
}

function detail() {
  const Detail = registries.detail.get('badge-field');
  if (Detail === undefined) throw new Error('no detail renderer');
  return Detail;
}

describe('badge separator', () => {
  it('draws one badge per entry in the list', () => {
    const Index = index();
    const { container } = render(<Index field={field} cell={{ value: 'vip, wholesale', display: 'vip, wholesale', ...{ badges } }} />);

    expect(container.querySelectorAll('[data-lathe-badge-type]')).toHaveLength(2);
    expect(screen.getByText('vip')).toBeTruthy();
    expect(screen.getByText('wholesale')).toBeTruthy();
  });

  it('draws nothing for an empty badges list', () => {
    const Index = index();
    const { container } = render(<Index field={field} cell={{ value: '', display: '', ...{ badges: [] } }} />);

    expect(container.querySelectorAll('[data-lathe-badge-type]')).toHaveLength(0);
  });

  it('draws the badges on the detail page', () => {
    const Detail = detail();
    const data = { ...field, value: 'vip, wholesale', display: 'vip, wholesale', badges } as DetailFieldData;
    const { container } = render(<Detail field={data} />);

    expect(container.querySelectorAll('[data-lathe-badge-type]')).toHaveLength(2);
    expect(screen.getByText('wholesale')).toBeTruthy();
  });

  it('keeps the plain text on a detail cell without badges', () => {
    const Detail = detail();
    const data = { ...field, value: 'paid', display: 'Paid' } as DetailFieldData;
    const { container } = render(<Detail field={data} />);

    expect(container.textContent).toBe('Paid');
    expect(container.querySelectorAll('[data-lathe-badge-type]')).toHaveLength(0);
  });
});
