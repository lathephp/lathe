import { lazyNamed } from '../../lib/lazy';

// The tags input loads with a form, not with the index; its cells and details stay eager.
export const TagsForm = lazyNamed(() => import('./TagsForm').then((module) => module.TagsForm));
