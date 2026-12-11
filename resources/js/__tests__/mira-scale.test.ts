/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buttonClass } from '../components/ui/Button';
import { triggerClass } from '../components/ui/Select';
import { toggleGroupItem } from '../components/ui/ToggleGroup';

// Read from disk: Vitest turns a stylesheet import into an empty string.
const app = readFileSync('resources/css/app.css', 'utf8');
const mira = readFileSync('resources/css/styles/style-mira.css', 'utf8');

// The font size utilities these rules use, in px; inherit takes the parent's.
const sizes: Record<string, number | 'inherit'> = { xs: 12, sm: 14, '[13px]': 13, '[11px]': 11, '[0.625rem]': 10, '[length:inherit]': 'inherit' };

interface Rule {
  selectors: string[];
  size: number | 'inherit';
  important: boolean;
  /** 0 for the style sheet, which theme-mira.css imports into the base layer; 1 for app.css's components layer. */
  layer: number;
  order: number;
}

/**
 * Each rule at the top of its layer or style block, two spaces in, that sets a font size with no
 * variant. Rules inside @media sit deeper and are left out: this reads a 1280 px window.
 */
function rules(css: string, layer: number, scope: string): Rule[] {
  return [...css.matchAll(/^ {2}([^\s@/{}][^{}]*?)\s*\{\s*@apply ([^;]+);\s*\}/gm)].flatMap((match, order) => {
    const utility = (match[2] ?? '').split(/\s+/).find((each) => /^text-([\w.[\]:-]+?)(\/[\w.]+)?!?$/.test(each) && sizes[(/^text-([\w.[\]:-]+?)(?:\/[\w.]+)?!?$/.exec(each) ?? [])[1] ?? ''] !== undefined);

    if (utility === undefined) {
      return [];
    }

    const key = (/^text-([\w.[\]:-]+?)(?:\/[\w.]+)?!?$/.exec(utility) ?? [])[1] ?? '';
    const selectors = (match[1] ?? '').split(/,(?![^(]*\))/).map((selector) => `${scope}${selector.trim()}`);

    return [{ selectors, size: sizes[key] ?? 16, important: utility.endsWith('!'), layer, order }];
  });
}

const all = [...rules(mira, 0, '.style-mira '), ...rules(app, 1, '')];

/** A selector's weight: ids, then classes, attributes and pseudo-classes, then type names; :where() adds none. */
function specificity(selector: string): number {
  const plain = selector.replace(/:where\([^)]*\)/g, '').replace(/:(not|is)\(/g, ' (');

  return (plain.match(/#[\w-]/g) ?? []).length * 10000 + (plain.match(/\.[\w-]|\[|:[\w-]/g) ?? []).length * 100 + (plain.match(/(^|[\s>+~(])[a-z][\w-]*/g) ?? []).length;
}

function weight(element: Element, rule: Rule): number {
  return Math.max(...rule.selectors.map((selector) => (element.matches(selector) ? specificity(selector) : -1)));
}

/** The font size the cascade gives `element`: an important rule beats every normal one, and among those the earlier layer wins. */
function fontSize(element: Element): number {
  const reaching = all.filter((rule) => weight(element, rule) >= 0);
  const rank = (rule: Rule) => [rule.important ? 1 : 0, rule.important ? -rule.layer : rule.layer, weight(element, rule), rule.order];
  const winner = reaching.sort((a, b) => {
    const [left, right] = [rank(a), rank(b)];
    const at = left.findIndex((value, index) => value !== right[index]);

    return at === -1 ? 0 : (left[at] ?? 0) - (right[at] ?? 0);
  }).at(-1);

  if (winner === undefined || winner.size === 'inherit') {
    return element.parentElement === null ? 16 : fontSize(element.parentElement);
  }

  return winner.size;
}

function control(tag: string, className: string, data: Record<string, string> = {}): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  Object.assign(element.dataset, data);

  return element;
}

describe("mira's compact scale on the index", () => {
  it("draws the toolbar's labels at one size", () => {
    document.body.className = 'style-mira';
    document.body.innerHTML = '<div class="lathe-toolbar"><div></div><div></div></div>';
    const [start, end] = Array.from(document.querySelectorAll('.lathe-toolbar > div'));
    const labels = {
      views: control('button', buttonClass('ghost', 'sm')),
      filter: control('button', buttonClass('outline', 'sm')),
      group: control('button', `${triggerClass} lathe-group`, { slot: 'select-trigger', size: 'sm' }),
      table: control('button', toggleGroupItem.className, { slot: toggleGroupItem['data-slot'] }),
      autoRefresh: control('button', `${buttonClass('ghost', 'sm')} lathe-polling`),
    };
    start?.append(labels.views, labels.filter, labels.group, labels.table);
    end?.append(labels.autoRefresh);

    expect(Object.fromEntries(Object.entries(labels).map(([name, label]) => [name, fontSize(label)]))).toEqual({ views: 12, filter: 12, group: 12, table: 12, autoRefresh: 12 });
  });

  it('draws a sortable column header at the size of the others', () => {
    document.body.className = 'style-mira';
    document.body.innerHTML = '<table data-lathe-table class="w-full text-sm"><thead><tr><th class="px-3">Status</th><th class="px-3"></th></tr></thead></table>';
    const [plain, sortable] = Array.from(document.querySelectorAll('th'));
    const sort = control('button', `${buttonClass('ghost', 'xs')} lathe-sort h-auto`);
    sortable?.append(sort);

    expect([fontSize(plain as Element), fontSize(sort)]).toEqual([11, 11]);
  });
});
