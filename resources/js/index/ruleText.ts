import { formatCurrency, formatNumber, type Translator } from '@lathephp/core';
import type { RuleConstraint } from './types';

/** One rule as the URL holds it: value is a string, a [from, to] pair for between, absent for empty, true and false. */
export interface Rule {
  key: string;
  op: string;
  value?: string | [string, string];
}

export interface RuleGroup {
  join: 'and' | 'or';
  rules: Rule[];
}

/** A rule filter's value: its top-level rules and groups, one level deep. */
export interface Rules {
  join: 'and' | 'or';
  rules: (Rule | RuleGroup)[];
}

export const isGroup = (item: Rule | RuleGroup): item is RuleGroup => 'rules' in item;

/** The builder's word for an operator id. Each is a literal call, so the translation check finds it. */
export function operatorLabel(op: string, __: Translator): string {
  switch (op) {
    case 'contains':
      return __('contains');
    case 'not_contains':
      return __('does not contain');
    case 'is':
      return __('is');
    case 'starts_with':
      return __('starts with');
    case 'ends_with':
      return __('ends with');
    case 'empty':
      return __('is empty');
    case 'gt':
      return __('greater than');
    case 'lt':
      return __('less than');
    case 'between':
      return __('between');
    case 'is_not':
      return __('is not');
    case 'before':
      return __('before');
    case 'after':
      return __('after');
    case 'true':
      return __('is true');
    case 'false':
      return __('is false');
    default:
      return op;
  }
}

// A number's is, gt and lt read as signs.
const signs: Record<string, string> = { is: '=', gt: '>', lt: '<' };

function ruleText(rule: Rule, constraints: RuleConstraint[], __: Translator): string {
  const constraint = constraints.find((candidate) => candidate.key === rule.key);
  const label = constraint?.label ?? rule.key;
  const shown = (value: string) =>
    constraint?.type === 'number'
      ? constraint.currency !== null
        ? formatCurrency(value, constraint.currency)
        : formatNumber(value)
      : constraint?.type === 'select'
        ? (constraint.options?.find((option) => option.value === value)?.label ?? value)
        : value;
  const { value } = rule;

  if (Array.isArray(value)) {
    return `${label} ${shown(value[0])} – ${shown(value[1])}`;
  }

  const word = constraint?.type === 'number' ? (signs[rule.op] ?? operatorLabel(rule.op, __)) : operatorLabel(rule.op, __);

  return value === undefined ? `${label} ${word}` : `${label} ${word} ${shown(value)}`;
}

/** The chip's text: the filter's name and its rules joined by their join word, a group in parentheses. */
export function rulesText(name: string, rules: Rules, constraints: RuleConstraint[], __: Translator): string {
  const joined = (join: 'and' | 'or', parts: string[]) => parts.join(join === 'and' ? ` ${__('and')} ` : ` ${__('or')} `);
  const parts = rules.rules.map((item) => (isGroup(item) ? `(${joined(item.join, item.rules.map((rule) => ruleText(rule, constraints, __)))})` : ruleText(item, constraints, __)));

  return `${name}: ${joined(rules.join, parts)}`;
}
