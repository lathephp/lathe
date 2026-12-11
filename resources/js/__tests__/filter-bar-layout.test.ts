/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read from disk: Vitest turns a stylesheet import into an empty string.
const css = readFileSync('resources/css/app.css', 'utf8');

/** The body of the first `@media (<query>)` block that holds `selector`, braces balanced. */
function media(query: string, selector: string): string {
  let from = 0;

  for (;;) {
    const start = css.indexOf(`@media (${query}) {`, from);

    if (start === -1) {
      return '';
    }

    let depth = 0;
    let end = start;

    for (let index = css.indexOf('{', start); index < css.length; index++) {
      depth += css[index] === '{' ? 1 : css[index] === '}' ? -1 : 0;

      if (depth === 0) {
        end = index;
        break;
      }
    }

    const body = css.slice(start, end);

    if (body.includes(selector)) {
      return body;
    }

    from = end;
  }
}

/** The @apply list of a rule, read from `source`. */
function rule(source: string, selector: string): string[] {
  const at = source.indexOf(`${selector} {`);
  const match = /@apply ([^;]+);/.exec(source.slice(at));

  return at === -1 || match === null ? [] : (match[1] ?? '').split(/\s+/);
}

describe('the filter bar on a phone', () => {
  // At 390 px a browser measured a server-written chip wrapping the box to two lines and pushing Filter to a row of its own.
  it('takes a whole row under Views and Filter and drops its 320 px floor, so a chip fits on one line and the page never scrolls sideways', () => {
    expect(rule(css, '.lathe-bar')).toContain('min-w-[320px]');
    const phone = media('width < 48rem', '.lathe-bar {');

    expect(rule(phone, '.lathe-bar')).toEqual(expect.arrayContaining(['order-last', 'basis-full', 'min-w-0']));
    expect(rule(phone, '.lathe-bar + .lathe-button')).toContain('ms-auto');
    // A list with a standalone action keeps Actions on that first row: the left group opens into the
    // toolbar's own wrapping row, so the bar spans the toolbar and not only the group beside Actions.
    expect(rule(phone, '.lathe-toolbar:not([data-selecting])')).toContain('flex-wrap');
    expect(rule(phone, '.lathe-toolbar:not([data-selecting]) > div:first-child')).toContain('contents!');
    expect(rule(phone, '.lathe-toolbar:not([data-selecting]) > div:first-child + div')).toContain('ms-0!');
    // Items that draw nothing on a phone would each still take a gap and pull Filter off the row's end.
    expect(rule(phone, '.lathe-toolbar:not([data-selecting]) > div:first-child + div:not(:has(> :not(.lathe-polling):not(:empty)))')).toContain('hidden!');
  });

  // At 390 px a browser measured the suggestions as a sheet pinned to the screen's bottom, 460 px below the search box, with the cards showing through it.
  it('opens its suggestions under the search box, as on a desktop, on an opaque fill', () => {
    const phone = media('width < 48rem', '.lathe-bar-list');

    // The positioner places the list 6 px under the box; no phone rule moves it.
    expect(rule(phone, ':has(> .lathe-bar-list)')).toEqual([]);
    // The styles' cn-menu-translucent fill is 70% popover; a list over cards on a phone is opaque.
    expect(rule(phone, '.lathe-bar-list')).toEqual(['bg-popover']);
  });
});

describe('a filter bar chip', () => {
  it('never grows past the bar: a long label ends in an ellipsis', () => {
    expect(rule(css, '.lathe-bar-box > [data-slot="combobox-chip"]')).toEqual(expect.arrayContaining(['max-w-full', 'min-w-0']));
    expect(rule(css, '.lathe-bar-box > [data-slot="combobox-chip"] > span')).toContain('truncate');
  });
});

describe('the views rail', () => {
  it('shows from 1100 px and folds into the Views menu below it', () => {
    expect(rule(css, '.lathe-views-rail')).toContain('hidden');

    const wide = media('width >= 1100px', '.lathe-views-rail');

    expect(rule(wide, '.lathe-views-rail')).toContain('flex');
    expect(rule(wide, '.lathe-views-menu')).toContain('hidden');
  });

  it('folds into the Views menu beside an open preview panel from 1280 px', () => {
    const wide = media('width >= 80rem', '[data-preview-open] > .lathe-views-rail');

    expect(rule(wide, '[data-preview-open] > .lathe-views-rail')).toContain('hidden');
    expect(rule(wide, '[data-preview-open] .lathe-views-menu')).toContain('block');
  });

  it('folds into the Views menu from 1100 px when the table would not fit beside it', () => {
    const wide = media('width >= 1100px', '[data-rail-folded] > .lathe-views-rail');

    expect(rule(wide, '[data-rail-folded] > .lathe-views-rail')).toContain('hidden');
    expect(rule(wide, '[data-rail-folded] .lathe-views-menu')).toContain('block');
  });
});
