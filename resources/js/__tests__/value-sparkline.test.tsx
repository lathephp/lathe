import { queryClient } from '@lathephp/core';
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetDescriptor } from '../widgets/types';
import { renderPage } from './support';

beforeEach(() => {
  queryClient.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const descriptor: WidgetDescriptor = {
  name: 'Revenue',
  uriKey: 'revenue',
  component: 'value-widget',
  width: '1/4',
  columns: 3,
  height: 'fixed',
  help: null,
  helpWidth: 250,
  refreshEvery: 0,
  refreshWhenActionsRun: false,
  refreshWhenFiltersChange: false,
  onlyOnDetail: false,
  requestsValue: true,
  ranges: [],
  icon: 'dollar-sign',
};

const dashboard = { uriKey: 'main', name: 'Sales', description: null, icon: null, showRefreshButton: false, customizable: false, customized: false, ranges: [], range: 30 };

/** A quarter-width Revenue card answering with this sparkline, or none. */
async function revenue(sparkline?: unknown[]) {
  const value = {
    value: 1831273.43,
    previous: 1500000,
    change: 22.08,
    previousLabel: null,
    prefix: '$',
    suffix: null,
    suffixInflection: true,
    format: '.00',
    allowZeroResult: false,
    copyable: false,
    description: 'From 31 orders',
    ...(sparkline === undefined ? {} : { sparkline }),
  };

  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ name: 'Revenue', uriKey: 'revenue', component: 'value-widget', value }), { status: 200 }));
  renderPage('Dashboard', { dashboard, widgets: [descriptor] });

  return (await screen.findByText('$1,831,273.43')).closest<HTMLElement>('[data-lathe-widget="revenue"]') as HTMLElement;
}

const thirty = Array.from({ length: 30 }, (_, index) => 100 + ((index * 37) % 11) * 20);
const pointsOf = (line: HTMLElement) => (line.querySelector('polyline')?.getAttribute('points') ?? '').split(' ');

describe('a value card with a sparkline at quarter width', () => {
  it('keeps the figure whole on one element', async () => {
    const card = await revenue(thirty);
    const figure = within(card).getByText('$1,831,273.43');

    expect(figure.tagName).toBe('P');
    expect(figure.className).toContain('max-md:whitespace-nowrap');
    expect(figure.className).toContain('wrap-anywhere');
    expect(within(card).getByText('From 31 orders')).toBeTruthy();
  });

  it('draws one point a number in a line under the figure, fitted to the card', async () => {
    const card = await revenue(thirty);
    const figure = within(card).getByText('$1,831,273.43');
    const line = within(card).getByRole('img', { name: 'Trend over the range' });

    expect(pointsOf(line)).toHaveLength(30);
    expect(figure.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line.getAttribute('preserveAspectRatio')).toBe('none');
    expect(line.getAttribute('class')).toContain('w-full');
    expect(line.getAttribute('class')).toContain('h-8');
  });

  it('draws the line in a row of its own, so its full width never squeezes the figure', async () => {
    const card = await revenue(thirty);
    const figureRow = within(card).getByText('$1,831,273.43').parentElement as HTMLElement;
    const line = within(card).getByRole('img', { name: 'Trend over the range' });

    expect(figureRow.contains(line)).toBe(false);
    expect(line.parentElement).toBe(figureRow.parentElement);
  });

  it('draws no line when the card sends none', async () => {
    const card = await revenue();

    expect(within(card).queryByRole('img')).toBeNull();
  });

  it('draws a line of one number and of equal numbers without NaN', async () => {
    for (const series of [[5], [7, 7, 7, 7]]) {
      queryClient.clear();
      document.body.innerHTML = '';
      const card = await revenue(series);
      const points = within(card).getByRole('img', { name: 'Trend over the range' }).querySelector('polyline')?.getAttribute('points') ?? '';

      expect(points).not.toContain('NaN');
      expect(points.split(' ').length).toBeGreaterThanOrEqual(2);
    }
  });
});
