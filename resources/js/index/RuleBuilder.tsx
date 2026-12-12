import { useTranslation } from '@lathephp/core';
import { X } from 'lucide-react';
import { type Ref, Suspense, useId, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Input, inputClass } from '../components/ui/input';
import { Select } from '../components/ui/Select';
import { DateText } from '../fields/date/lazy';
import { isGroup, operatorLabel, type Rule, type RuleGroup, type Rules, rulesText } from './ruleText';
import type { IndexFilter, RuleConstraint } from './types';
import type { FilterValue } from './useIndexState';

/** A rule as the builder edits it: values holds as many inputs as its operator takes. */
interface Draft {
  id: number;
  key: string;
  op: string;
  values: string[];
}

interface DraftGroup {
  id: number;
  join: 'and' | 'or';
  rules: Draft[];
}

type Item = Draft | DraftGroup;

const isDraftGroup = (item: Item): item is DraftGroup => 'rules' in item;

// The server's default when a filter leaves maxRules out.
const defaultMaxRules = 20;

/** How many values an operator takes: two for between, none for empty, true and false. */
function arity(op: string): number {
  return op === 'between' ? 2 : op === 'empty' || op === 'true' || op === 'false' ? 0 : 1;
}

let nextId = 0;

function blank(constraint: RuleConstraint | undefined): Draft {
  const op = constraint?.operators[0] ?? '';

  return { id: nextId++, key: constraint?.key ?? '', op, values: Array.from({ length: arity(op) }, () => '') };
}

function draft(rule: Rule): Draft {
  const values = rule.value === undefined ? [] : Array.isArray(rule.value) ? [...rule.value] : [rule.value];

  return { id: nextId++, key: rule.key, op: rule.op, values };
}

/** The applied value's rules, or null when it holds none the builder can read. */
function parse(value: FilterValue | undefined): { join: 'and' | 'or'; items: Item[] } | null {
  if (typeof value !== 'string') {
    return null;
  }

  try {
    const rules = JSON.parse(value) as Rules;

    return {
      join: rules.join === 'or' ? 'or' : 'and',
      items: rules.rules.map((item) => (isGroup(item) ? { id: nextId++, join: item.join === 'or' ? 'or' : 'and', rules: item.rules.map(draft) } : draft(item))),
    };
  } catch {
    return null;
  }
}

/** Whether a value is one the server takes: text up to 255 characters, a number in whole units, or to the cent with a currency. */
function takes(constraint: RuleConstraint | undefined, value: string): boolean {
  const trimmed = value.trim();

  // The server takes a value of at most 255 characters.
  if (constraint?.type !== 'number') {
    return trimmed !== '' && trimmed.length <= 255;
  }

  return (constraint.currency === null ? /^-?\d+$/ : /^-?\d+(\.\d{1,2})?$/).test(trimmed);
}

/** The rule as the URL writes it, keys in the server's order. */
function written({ key, op, values }: Draft): Rule {
  const [first = '', second = ''] = values.map((side) => side.trim());

  return values.length === 0 ? { key, op } : { key, op, value: values.length === 2 ? [first, second] : first };
}

interface RuleBuilderProps {
  ref: Ref<HTMLFormElement>;
  filter: IndexFilter;
  /** The applied chip's value, whose rules the builder opens with. */
  value: FilterValue | undefined;
  /** The rules as one JSON string, and the chip's text for them. */
  onApply: (value: string, label: string) => void;
}

/** A rule filter's form: a join, rules and one level of groups of rules, and Apply. */
export function RuleBuilder({ ref, filter, value, onApply }: RuleBuilderProps) {
  const { __ } = useTranslation();
  const prefix = useId();
  const constraints = filter.constraints ?? [];
  const max = filter.maxRules ?? defaultMaxRules;
  const [state, setState] = useState(() => parse(value) ?? { join: 'and' as const, items: [blank(constraints[0])] });
  // The rule Add rule made, whose field takes the focus once drawn.
  const focusing = useRef<number | null>(null);
  const drafts = state.items.flatMap((item) => (isDraftGroup(item) ? item.rules : [item]));
  const full = drafts.length >= max;
  const complete =
    drafts.length > 0 && drafts.every((rule) => rule.values.every((side) => takes(constraints.find((constraint) => constraint.key === rule.key), side)));
  const fieldId = (rule: Pick<Draft, 'id'>) => `${prefix}-${String(rule.id)}-field`;
  const joins = [
    { value: 'and', label: __('All rules (AND)') },
    { value: 'or', label: __('Any rule (OR)') },
  ];

  useLayoutEffect(() => {
    if (focusing.current !== null) {
      document.getElementById(fieldId({ id: focusing.current }))?.focus();
      focusing.current = null;
    }
  });

  const setItems = (items: Item[]) => {
    // A group whose last rule goes goes with it.
    setState({ ...state, items: items.filter((item) => !isDraftGroup(item) || item.rules.length > 0) });
  };

  /** Puts `next` in the place of the rule with its id, wherever it is. */
  const replace = (next: Draft | null, id: number) => {
    const swap = (rules: Draft[]) => rules.flatMap((rule) => (rule.id === id ? (next === null ? [] : [next]) : [rule]));

    setItems(state.items.flatMap((item): Item[] => (isDraftGroup(item) ? [{ ...item, rules: swap(item.rules) }] : swap([item]))));
  };

  const add = (group: DraftGroup | null) => {
    const rule = blank(constraints[0]);

    focusing.current = rule.id;
    setItems(group === null ? [...state.items, rule] : state.items.map((item) => (item === group ? { ...group, rules: [...group.rules, rule] } : item)));
  };

  const joinSelect = (join: 'and' | 'or', onChange: (join: 'and' | 'or') => void) => (
    <Select
      aria-label={__('Join')}
      size="sm"
      options={joins}
      value={join}
      onChange={(next) => {
        onChange(next === 'or' ? 'or' : 'and');
      }}
    />
  );

  const valueInput = (rule: Draft, constraint: RuleConstraint | undefined, index: number) => {
    const label = rule.values.length === 2 ? (index === 0 ? __('From') : __('To')) : __('Value');
    const side = rule.values[index] ?? '';
    const change = (next: string) => {
      replace({ ...rule, values: rule.values.map((old, at) => (at === index ? next : old)) }, rule.id);
    };

    if (constraint?.type === 'select') {
      return <Select key={index} aria-label={label} size="sm" className="min-w-24 flex-1" options={constraint.options ?? []} value={side} onChange={change} />;
    }

    if (constraint?.type === 'date') {
      return (
        <Suspense key={index} fallback={<div className="h-9 min-w-32 flex-1" aria-hidden="true" />}>
          <div className="flex min-w-32 flex-1">
            <DateText time={false} className={inputClass} label={label} value={side} onChange={change} />
          </div>
        </Suspense>
      );
    }

    return (
      <Input
        key={index}
        aria-label={label}
        className="min-w-24 flex-1"
        inputMode={constraint?.type === 'number' ? 'decimal' : undefined}
        value={side}
        onChange={(event) => {
          change(event.target.value);
        }}
      />
    );
  };

  const row = (rule: Draft) => {
    const constraint = constraints.find((candidate) => candidate.key === rule.key);

    return (
      // Wraps under the list's width, so a phone needs no sideways scroll.
      <div key={rule.id} role="group" aria-label={__('Rule')} className="flex flex-wrap items-center gap-2">
        <Select
          id={fieldId(rule)}
          aria-label={__('Field')}
          size="sm"
          options={constraints.map((candidate) => ({ value: candidate.key, label: candidate.label }))}
          value={rule.key}
          onChange={(key) => {
            replace({ ...blank(constraints.find((candidate) => candidate.key === key)), id: rule.id }, rule.id);
          }}
        />
        <Select
          aria-label={__('Operator')}
          size="sm"
          options={(constraint?.operators ?? []).map((op) => ({ value: op, label: operatorLabel(op, __) }))}
          value={rule.op}
          onChange={(op) => {
            replace({ ...rule, op, values: Array.from({ length: arity(op) }, (_, index) => rule.values[index] ?? '') }, rule.id);
          }}
        />
        {rule.values.map((_, index) => valueInput(rule, constraint, index))}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={__('Remove rule')}
          onClick={() => {
            replace(null, rule.id);
          }}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    );
  };

  return (
    <form
      ref={ref}
      aria-labelledby={`${prefix}-title`}
      className="grid gap-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();

        if (!complete) {
          return;
        }

        const rules: Rules = {
          join: state.join,
          rules: state.items.map((item): Rule | RuleGroup => (isDraftGroup(item) ? { join: item.join, rules: item.rules.map(written) } : written(item))),
        };

        onApply(JSON.stringify(rules), rulesText(filter.name, rules, constraints, __));
      }}
    >
      <div className="cn-popover-header">
        <h2 id={`${prefix}-title`} className="cn-popover-title">
          {filter.name}
        </h2>
      </div>
      {joinSelect(state.join, (join) => {
        setState({ ...state, join });
      })}
      {state.items.map((item) =>
        isDraftGroup(item) ? (
          <div key={item.id} role="group" aria-label={__('Group')} className="grid gap-2 rounded-md border p-2">
            {joinSelect(item.join, (join) => {
              setItems(state.items.map((other) => (other === item ? { ...item, join } : other)));
            })}
            {item.rules.map(row)}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={full}
                onClick={() => {
                  add(item);
                }}
              >
                {__('Add rule')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setItems(state.items.filter((other) => other !== item));
                }}
              >
                {__('Remove group')}
              </Button>
            </div>
          </div>
        ) : (
          row(item)
        ),
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => {
            add(null);
          }}
        >
          {__('Add rule')}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => {
            setItems([...state.items, { id: nextId++, join: 'and', rules: [blank(constraints[0])] }]);
          }}
        >
          {__('Add group')}
        </Button>
        {/* On a phone, Apply stands at the 40 px of the search box above it. */}
        <Button type="submit" size="sm" className="ms-auto max-md:h-10" disabled={!complete}>
          {__('Apply')}
        </Button>
      </div>
    </form>
  );
}
