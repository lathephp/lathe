/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buttonClass } from '../components/ui/Button';
import { toggleGroupItem } from '../components/ui/ToggleGroup';

// Read from disk: Vitest turns a stylesheet import into an empty string.
const css = readFileSync('resources/css/app.css', 'utf8');
// A selector list splits at its top-level commas only, not those inside :where() or :not().
const toolbarRules = [...css.matchAll(/^\s*(\.lathe-toolbar[^{]*?)\s*\{([^}]*)\}/gm)].map((match) => ({
  selectors: (match[1] ?? '').split(/,(?![^(]*\))/),
  body: match[2] ?? '',
}));

/** The letter spacing, in px, a toolbar control's 12 px sera label keeps: sera's tracking-widest is 0.1em, unless a toolbar rule sets it back. */
function tracking(element: Element): number {
  const normal = toolbarRules.some((rule) => rule.selectors.some((selector) => element.matches(selector)) && /\stracking-normal[\s;]/.test(rule.body));

  return normal ? 0 : 1.2;
}

/** The utilities of the app.css rule with exactly this selector. */
function rule(selector: string): string[] {
  const match = new RegExp(`^\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{\\s*@apply ([^;}]+)`, 'm').exec(css);

  return (match?.[1] ?? '').trim().split(/\s+/);
}

/**
 * The px Group's label takes in sera, as measured in Chromium in Archivo: "Group" at 13 px medium,
 * the label the 77 px below was read with, or its capitals at sera's button weight.
 */
function groupLabel(): number {
  const utilities = [...rule('.lathe-group'), ...rule('.style-sera .lathe-group')];
  const size = utilities.includes('text-xs') ? '12' : '13';
  const widths: Record<string, number> = { 'Group 13': 37.25, 'GROUP 12': 44.19, 'GROUP 13': 47.88 };

  return widths[`${utilities.includes('uppercase') ? 'GROUP' : 'Group'} ${size}`] ?? Number.NaN;
}

function control(tag: string, className: string): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;

  return element;
}

describe('the index toolbar in sera at 1280', () => {
  // Measured in sera at 1280 on Orders: the toolbar's content box is 944 px. Auto refresh takes
  // 147 px and a 4 px gap, which leaves 793 px for the group before it. That group asks for
  // Views 118, Filter 90, Group 77 and Table/Board 193, the filter bar's 320 px floor, and 24 px of
  // gaps and margins: 822 px, so Table/Board wrapped to a second row. Each width holds 1.2 px after
  // every letter of VIEWS ALL (9 with the space), FILTER (6), TABLE and BOARD (10), and AUTO REFRESH (12).
  // The widths were read off a screenshot, so the row keeps 8 px to spare. Group's 77 px held its
  // label in sentence case; its capitals take what they measure over that.
  it('keeps Table and Board on the first row', () => {
    document.body.innerHTML = '<div class="lathe-toolbar"><div></div><div></div></div>';
    const [start, end] = Array.from(document.querySelectorAll('.lathe-toolbar > div'));
    const views = control('button', buttonClass('ghost', 'sm'));
    const filter = control('button', buttonClass('outline', 'sm'));
    const segment = control('button', toggleGroupItem.className);
    segment.dataset.slot = toggleGroupItem['data-slot'];
    const polling = control('button', `${buttonClass('ghost', 'sm')} lathe-polling`);
    start?.append(views, filter, segment);
    end?.append(polling);

    const group = 822 - (1.2 - tracking(views)) * 9 - (1.2 - tracking(filter)) * 6 - (1.2 - tracking(segment)) * 10 + (groupLabel() - 37.25);
    const room = 793 + (1.2 - tracking(polling)) * 12;

    expect(group).toBeLessThanOrEqual(room - 8);
  });
});
