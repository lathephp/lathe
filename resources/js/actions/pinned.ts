import type { ActionMeta } from './types';

/**
 * How a pinned action's button draws: a destructive one red, a toned one filled in its tone
 * (app.css reads data-lathe-pinned-tone), any other outlined.
 */
export function pinnedButton(action: ActionMeta): { variant: 'default' | 'outline' | 'destructive'; 'data-lathe-pinned-tone'?: string } {
  if (action.destructive) {
    return { variant: 'destructive' };
  }

  return action.tone === undefined || action.tone === null ? { variant: 'outline' } : { variant: 'default', 'data-lathe-pinned-tone': action.tone };
}
