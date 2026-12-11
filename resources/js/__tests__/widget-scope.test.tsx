import { queryClient } from '@lathephp/core';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WidgetDescriptor } from '../widgets/types';
import { WidgetCard } from '../widgets/WidgetCard';

beforeEach(() => {
  queryClient.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const revenue: WidgetDescriptor = {
  name: 'Revenue',
  uriKey: 'revenue',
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

/** Answers the value request with 20, and the scope when one is given. */
function answer(scope?: string) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({
          name: 'Revenue',
          uriKey: 'revenue',
          component: 'value-widget',
          value: { value: 20, previous: null, change: null, previousLabel: null, prefix: null, suffix: null, suffixInflection: true, format: null, allowZeroResult: false, copyable: false },
          ...(scope === undefined ? {} : { scope }),
        }),
        { status: 200 },
      ),
    ),
  );
}

it('draws the scope beside the title of a card that follows the list', async () => {
  answer('Pending');
  render(<WidgetCard widget={revenue} url="/lathe/api/resources/orders/widgets/revenue" />);

  await screen.findByText('20');

  expect(screen.getByRole('heading', { name: 'Revenue' }).parentElement?.textContent).toBe('RevenuePending');
});

it('draws only the title without a scope', async () => {
  answer();
  render(<WidgetCard widget={revenue} url="/lathe/api/resources/orders/widgets/revenue" />);

  await screen.findByText('20');

  expect(screen.getByRole('heading', { name: 'Revenue' }).parentElement?.textContent).toBe('Revenue');
});
