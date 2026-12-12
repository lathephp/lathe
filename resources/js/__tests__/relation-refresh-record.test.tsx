import { queryClient } from '@lathephp/core';
import { router } from '@inertiajs/react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRelationActions } from '../relations/useRelationActions';

afterEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
});

function setup(refreshesRecord: boolean) {
  vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })));
  const reload = vi.spyOn(router, 'reload').mockImplementation(() => undefined);
  const { result } = renderHook(() => useRelationActions('products', 1, 'tags', refreshesRecord));

  return { actions: result.current, reload };
}

describe('a panel that refreshes its record', () => {
  it('reloads only the record prop after an attach, a pivot save and a detach', async () => {
    const { actions, reload } = setup(true);

    await actions.attach(1, { position: 2 });
    await actions.updatePivot(4, undefined, { position: 5 });
    await actions.detach(5, undefined);

    expect(reload.mock.calls).toEqual([[{ only: ['record'] }], [{ only: ['record'] }], [{ only: ['record'] }]]);
  });

  it('leaves the record alone when the panel does not ask', async () => {
    const { actions, reload } = setup(false);

    await actions.attach(1, { position: 2 });
    await actions.updatePivot(4, undefined, { position: 5 });
    await actions.detach(5, undefined);

    expect(reload).not.toHaveBeenCalled();
  });
});
