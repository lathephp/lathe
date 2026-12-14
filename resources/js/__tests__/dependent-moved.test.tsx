import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { FormFieldData } from '../fields/types';
import { DEPENDENCY_DEBOUNCE, useDependentFields } from '../records/useDependentFields';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('names only the watched attributes that moved, whatever else changed in the same wait', () => {
  vi.useFakeTimers();
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ patches: {}, changed: {} })));
  const build = vi.fn(() => ({ url: '/lookup', method: 'PATCH' as const, body: {} }));
  const fields = [
    { key: 'tracking_number', attribute: 'tracking_number' },
    { key: 'shipped_on', attribute: 'shipped_on' },
    { key: 'delivery_by', attribute: 'delivery_by', dependsOn: ['shipped_on'] },
  ] as FormFieldData[];
  const opening: Record<string, unknown> = { tracking_number: '', shipped_on: null, delivery_by: null };
  const { rerender } = renderHook(({ values }) => useDependentFields({ request: build, fields, values, dirty: new Set(), apply: () => undefined }), {
    initialProps: { values: opening },
  });

  rerender({ values: { tracking_number: '1Z', shipped_on: '2026-12-10', delivery_by: null } });
  act(() => {
    vi.advanceTimersByTime(DEPENDENCY_DEBOUNCE);
  });

  expect(build).toHaveBeenCalledWith(['delivery_by'], ['shipped_on'], expect.anything(), [], []);
});
