import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { cellClass } from '../widgets/layout';
import type { WidgetDescriptor } from '../widgets/types';
import { ValueCard } from '../widgets/ValueCard';

const widget: WidgetDescriptor = {
  name: 'Orders',
  uriKey: 'orders',
  component: 'value-widget',
  width: '1/3',
  columns: 4,
  height: 'fixed',
  help: null,
  helpWidth: 250,
  refreshEvery: 0,
  refreshWhenActionsRun: false,
  refreshWhenFiltersChange: false,
  onlyOnDetail: false,
  requestsValue: true,
  ranges: [],
};

function showValue(overrides: Record<string, unknown>) {
  const result = { value: 0, previous: null, change: null, previousLabel: null, prefix: null, suffix: null, suffixInflection: true, format: null, allowZeroResult: false, copyable: false, lowerIsBetter: false };

  return render(<ValueCard widget={widget} value={{ ...result, ...overrides }} />);
}

describe('a value card', () => {
  it('reads its description on a line under the figure and the change', () => {
    const { container } = showValue({ value: 25, previous: 20, change: 25, prefix: '$', description: 'From 3 orders' });

    const line = screen.getByText('From 3 orders');
    expect(line.tagName).toBe('P');
    expect((container.firstElementChild as HTMLElement).lastElementChild).toBe(line);
  });

  it('keeps its icon beside the figure when it carries a description', async () => {
    const { container } = render(<ValueCard widget={{ ...widget, icon: 'dollar-sign' }} value={{ value: 25, previous: 20, change: 25, previousLabel: null, prefix: '$', suffix: null, suffixInflection: true, format: null, allowZeroResult: false, copyable: false, lowerIsBetter: false, description: 'From 3 orders' }} />);

    await waitFor(() => {
      expect(container.querySelector('svg.lucide-dollar-sign')).not.toBeNull();
    });
    expect(screen.getByText('$25').closest('p')?.parentElement?.parentElement?.querySelector('svg.lucide-dollar-sign')).not.toBeNull();
    expect(screen.getByText('From 3 orders')).toBeTruthy();
  });

  // The figure's type is a share of its own box, so an icon beside it leaves the whole number on one line.
  it('sizes its figure by the room beside the icon, not by the whole card', () => {
    render(<ValueCard widget={{ ...widget, icon: 'dollar-sign' }} value={{ value: 1889278.68, previous: null, change: null, previousLabel: null, prefix: '$', suffix: null, suffixInflection: true, format: null, allowZeroResult: false, copyable: false, lowerIsBetter: false }} />);
    const box = (screen.getByText('$1,889,278.68').closest('p') as HTMLElement).parentElement as HTMLElement;

    expect(box.className.split(' ')).toEqual(expect.arrayContaining(['@container', 'min-w-0', 'flex-1']));
  });

  it('draws no description line when the result has none', () => {
    const { container } = showValue({ value: 25, previous: 20, change: 25, prefix: '$' });

    expect((container.firstElementChild as HTMLElement).children).toHaveLength(2);
  });

  it('shows its value in full digits, the change badge and "vs" the previous value', () => {
    showValue({ value: 1948466.99, previous: 1852565.92, change: 5.18, prefix: '$' });

    expect(screen.getByText('$1,948,466.99')).toBeTruthy();
    expect(screen.getByText('+5.2%').closest('[data-change]')?.getAttribute('data-change')).toBe('up');
    expect(screen.getByText('vs $1,852,565.92')).toBeTruthy();
  });

  it('keeps a short form for a phone beside the full digits', () => {
    showValue({ value: 1948466.99, prefix: '$' });

    const short = screen.getByText('$1.9M');
    expect(short.getAttribute('aria-hidden')).toBe('true');
    expect(short.className).toContain('md:hidden');
    expect(screen.getByText('$1,948,466.99').className).toContain('max-md:sr-only');
  });

  // jsdom does no layout, so this pins the classes; a browser check measured "$1,831,273.43" cut in a 222 px card at 26 px.
  it('steps its headline down with the card width from 768 px, so the whole amount shows with no ellipsis', () => {
    const { container } = showValue({ value: 1831273.43, prefix: '$' });
    const headline = screen.getByText('$1,831,273.43').closest('p') as HTMLElement;
    const classes = headline.className.split(' ');

    expect((container.firstElementChild as HTMLElement).className.split(' ')).toContain('@container');
    expect(classes).not.toContain('truncate');
    expect(classes).not.toContain('md:text-[26px]');
    expect(classes).toContain('md:text-[clamp(0.9375rem,11cqi,1.625rem)]');
    expect(classes).toContain('wrap-anywhere');
  });

  // jsdom does no layout, so this pins the classes; at 390 px a browser measured "$12,402,533.31" split after "3." in a 153 px value box at 18 px.
  it('keeps a long money figure on one line below 768 px, its type stepped down with the card width', () => {
    showValue({ value: 12402533.31, prefix: '$', format: '.00' });
    const classes = (screen.getByText('$12,402,533.31').closest('p') as HTMLElement).className.split(' ');

    expect(classes).toContain('max-md:whitespace-nowrap');
    expect(classes).toContain('text-[clamp(0.875rem,10cqi,1.125rem)]');
    expect(classes).not.toContain('text-lg');
  });

  it('shows a rise in the destructive subtle colour when lower is better', () => {
    showValue({ value: 382, previous: 344, change: 11, lowerIsBetter: true });

    const badge = screen.getByText('+11.0%').closest('[data-change]');
    expect(badge?.className).toContain('bg-destructive-subtle');
    expect(badge?.className).toContain('text-destructive-subtle-foreground');
  });

  it('shows a fall in the success subtle colour when lower is better', () => {
    showValue({ value: 300, previous: 344, change: -12.79, lowerIsBetter: true });

    expect(screen.getByText('-12.8%').closest('[data-change]')?.className).toContain('bg-success-subtle');
  });

  it('says there is nothing to compare with when the range before was empty', () => {
    showValue({ value: 5, previous: 0, change: null });

    expect(screen.getByText('No earlier data to compare with.')).toBeTruthy();
  });
});

describe('a card cell', () => {
  it('stretches to its row with height as a minimum, from a 768 px grid for a value card', () => {
    expect(cellClass(widget).split(' ')).toContain('@3xl:min-h-40');
    expect(cellClass({ ...widget, component: 'trend-widget' }).split(' ')).toContain('min-h-40');
    expect(cellClass({ ...widget, height: 'double' }).split(' ')).toContain('@3xl:min-h-80');
    expect(cellClass(widget)).not.toMatch(/(^|\s)h-40\b/);
  });

  it('sits a value or progress card two across below 768 px and any other card full width', () => {
    expect(cellClass(widget).split(' ')).toContain('col-span-6');
    expect(cellClass({ ...widget, component: 'progress-widget' }).split(' ')).toContain('col-span-6');
    expect(cellClass({ ...widget, component: 'trend-widget' }).split(' ')).toContain('col-span-12');
  });
});
