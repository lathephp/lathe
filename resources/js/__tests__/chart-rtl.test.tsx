import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DirectionProvider, type Direction } from '../lib/direction';
import { BarCard } from '../widgets/charts/BarCard';
import { TrendCard } from '../widgets/charts/TrendCard';
import type { WidgetDescriptor } from '../widgets/types';

afterEach(() => {
  vi.unstubAllGlobals();
});

const widget = { name: 'Revenue', uriKey: 'revenue', component: 'trend-widget', width: '1/3', columns: 4, height: 'fixed', help: null, helpWidth: 250, refreshEvery: 0, refreshWhenActionsRun: false, refreshWhenFiltersChange: false, onlyOnDetail: false, requestsValue: true, ranges: [], showAxes: true } as WidgetDescriptor;

const trend = {
  trend: { '2026-10-14T13:00:00+00:00': 4, '2026-10-14T14:00:00+00:00': 7 },
  value: 7,
  series: null,
  labels: null,
  prefix: '$',
  suffix: null,
  suffixInflection: true,
  format: null,
};

const bars = { bars: [{ label: 'Paid', value: 42, color: 'var(--chart-1)' }, { label: 'Open', value: 7, color: 'var(--chart-2)' }] };

// Where the gridlines run, as [x1, x2]. The axis reserves its width on the side it sits on:
// on the left the plot starts at that width, on the right it starts at the margin and ends short of the edge.
function plot(direction: Direction, card: 'trend' | 'bar') {
  // With reduced motion Recharts skips its animations, so a chart draws on the first render.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), addEventListener: () => undefined, removeEventListener: () => undefined }));
  render(<DirectionProvider direction={direction}>{card === 'trend' ? <TrendCard widget={widget} value={trend} /> : <BarCard widget={widget} value={bars} />}</DirectionProvider>);
  const line = document.querySelector('.recharts-cartesian-grid-horizontal line');

  return [line?.getAttribute('x1'), line?.getAttribute('x2')];
}

describe('the chart y-axis', () => {
  it.each([
    ['trend', ['0', '272']],
    ['bar', ['0', '284']],
  ] as const)('sits on the right, its width reserved, in a right-to-left %s card', (card, span) => {
    expect(plot('rtl', card)).toEqual(span);
  });

  it.each([
    ['trend', ['44', '316']],
    ['bar', ['36', '320']],
  ] as const)('stays on the left in a left-to-right %s card', (card, span) => {
    expect(plot('ltr', card)).toEqual(span);
  });

  // A tick label inherits the page's direction, and in right-to-left "start" is the text's right
  // edge: anchored there, a label on the right-hand axis grows leftward over the plot. "end" is the
  // edge away from the plot on whichever side the axis sits.
  it.each(['trend', 'bar'] as const)('anchors its labels on the side away from the plot in a right-to-left %s card', (card) => {
    plot('rtl', card);
    const anchors = [...document.querySelectorAll('.recharts-yAxis-tick-labels text')].map((text) => text.getAttribute('text-anchor'));

    expect(anchors.length).toBeGreaterThan(0);
    expect(new Set(anchors)).toEqual(new Set(['end']));
  });

  // With the value axis on the right, time runs from it too: the first point sits beside the axis,
  // as a right-to-left reader starts there, and the line runs leftward.
  it.each(['trend', 'bar'] as const)('runs time from the right in a right-to-left %s card', (card) => {
    plot('rtl', card);
    const xs = [...document.querySelectorAll('.recharts-xAxis-tick-labels text')].map((text) => Number(text.getAttribute('x')));

    expect(xs.length).toBeGreaterThan(1);
    expect(xs[0]).toBeGreaterThan(xs[xs.length - 1] ?? Infinity);
  });
});
