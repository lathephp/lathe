import { ApiError, request, useLathe, useTranslation } from '@lathephp/core';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
  useComboboxAnchor,
} from '@lathephp/ui/combobox';
import { Search } from 'lucide-react';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { composing } from '../lib/keys';
import { lazyNamed } from '../lib/lazy';
import { type BarHost, chipName } from './FilterBar';
import { chipValue } from './FilterChips';
import { FormFilterForm } from './FormFilterForm';
import { chipFromResults, type FilterChip, type LookupResult, parseToken, splitInput, suggest, type Suggestion, toUrlState } from './filterTokens';
import type { IndexFilter } from './types';
import type { IndexUrlState } from './useIndexState';

// A rule filter's builder and its chip text load when the list opens on a Resource that has one.
// Declared here, not in lazy.ts, which the first paint carries.
const RuleBuilder = lazyNamed(() => import('./RuleBuilder').then((module) => module.RuleBuilder));

// A chip change requests the list this long after the last one, so chips added together send one visit.
const waitMs = 300;

// The list searches a relation's options this long after the last keystroke.
const searchMs = 150;

// The list's width; a narrower bar gives it its own.
const listWidth = 320;

/**
 * Where the list opens: under the text cursor, so it follows the chips as they grow, and inside
 * the bar, so near the bar's end it moves back. Its start edge meets the input's start edge.
 */
export function listPlace(bar: DOMRect, field: DOMRect, rtl: boolean): DOMRect {
  const width = Math.min(listWidth, bar.width);
  const start = rtl ? field.right - width : field.left;
  const x = Math.min(Math.max(start, bar.left), bar.right - width);

  return new DOMRect(x, bar.top, width, bar.height);
}

const isSuggestion = (item: FilterChip | Suggestion): item is Suggestion => 'text' in item || 'chip' in item;

/** A filter's options matching the term, from the endpoint under `base`; null when the user may not list them. */
async function lookup(base: string, filter: IndexFilter, term: string): Promise<LookupResult[] | null> {
  const query = new URLSearchParams({ q: term, page: '1' }).toString();

  try {
    const found = await request<{ options: LookupResult[] }>(`${base}/filters/${encodeURIComponent(filter.key)}/options?${query}`);

    return found?.options ?? [];
  } catch (error) {
    // A failed search finds no match, which the chip shows in red.
    return error instanceof ApiError && error.status === 403 ? null : [];
  }
}

interface FilterBarEditorProps {
  /** The index page or the relation tab the bar searches. */
  host: BarHost;
  label: string;
  /** The chips the URL holds, with the first paint's labels. */
  urlChips: FilterChip[];
  /** On a saved view, what leaving it sets: no saved_tab, the view's search and sort. */
  leave: IndexUrlState;
  /** Tells the first paint the chips as drawn, for a search typed before their visit lands. */
  onChips: (chips: FilterChip[]) => void;
  text: string;
  /** Whether the first paint's input had the focus when the editor took over. */
  focus: boolean;
  /** Whether a press on the first paint's input loaded the editor, which opens the list as a click on it does. */
  pressed: boolean;
  /** Counts the Filter button's presses, each of which opens the list. */
  opens: number;
  onType: (text: string) => void;
  onSettle: (text: string) => void;
  visit: (changes: IndexUrlState) => void;
}

const applied = (chip: FilterChip) => chip.error === undefined;

/** The filter bar once focused: a Base UI chips input where Enter turns key:value tokens into chips and words into q. */
export function FilterBarEditor({ host, label, urlChips, leave, onChips, text, focus, pressed, opens, onType, onSettle, visit }: FilterBarEditorProps) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const { resource, filters, url } = host;
  const [chips, setChips] = useState(urlChips);
  const [seen, setSeen] = useState(url);
  const [open, setOpen] = useState(pressed);
  const [asked, setAsked] = useState(opens);
  // The relation options the last search found, kept while the next one loads.
  const [found, setFound] = useState<{ key: string; options: LookupResult[]; refused: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const anchor = useComboboxAnchor();
  const highlighted = useRef<FilterChip | Suggestion | undefined>(undefined);
  // The chips as last drawn, for an Enter that waited on a lookup.
  const latest = useRef(chips);
  const base = `${apiPath}/resources/${resource.uriKey}`;
  const suggested = suggest(text, filters?.available ?? [], { softDeletes: resource.softDeletes }, __);
  const searching = 'lookup' in suggested ? suggested.lookup : undefined;
  const items: Suggestion[] =
    'items' in suggested
      ? suggested.items
      : searching !== undefined && found?.key === searching.filter.key
        ? found.options.map((option) => ({ label: option.label, chip: chipFromResults(searching.filter, option.label, [option], __) }))
        : [];
  const refused = searching !== undefined && found?.key === searching.filter.key && found.refused;
  const help = 'help' in suggested ? suggested.help : refused ? __('You may not list these records.') : undefined;
  const form = 'form' in suggested ? suggested.form : undefined;
  // The list draws only when it has something to show, and only a drawn list takes Enter.
  const shown = open && (items.length > 0 || help !== undefined || form !== undefined);
  const searchFilter = searching?.filter;
  const searchTerm = searching?.term;
  const hasRules = filters?.available.some((filter) => filter.component === 'rule-filter') === true;

  useEffect(() => {
    if (open && hasRules) {
      void RuleBuilder.preload();
    }
  }, [open, hasRules]);

  useEffect(() => {
    if (searchFilter === undefined || searchTerm === undefined) {
      return;
    }

    let current = true;
    const timer = setTimeout(() => {
      void lookup(base, searchFilter, searchTerm).then((options) => {
        if (current) {
          setFound({ key: searchFilter.key, options: options ?? [], refused: options === null });
        }
      });
    }, searchMs);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [base, searchFilter, searchTerm]);

  if (opens !== asked) {
    setAsked(opens);
    setOpen(true);
  }

  // A visit landed: the URL's chips come back, and the red ones, which the URL never holds, stay.
  // A chip drawn with the same value keeps its label, since a relation tab gets no labels for a remote filter's records,
  // unless the server wrote the chip's text.
  if (url !== seen) {
    setSeen(url);
    setChips([
      ...urlChips.map(
        (chip) =>
          (filters?.indications?.[chip.key] === undefined ? chips.find((drawn) => applied(drawn) && drawn.key === chip.key && JSON.stringify(drawn.value) === JSON.stringify(chip.value)) : undefined) ?? chip,
      ),
      ...chips.filter((chip) => !applied(chip)),
    ]);
  }

  useLayoutEffect(() => {
    latest.current = chips;
    onChips(chips);
  });

  // Takes the focus where the first paint's input had it, the caret after the text typed meanwhile.
  // In the commit itself, so no frame shows the bar without its focus.
  useLayoutEffect(() => {
    const element = input.current;

    if (focus && element !== null) {
      element.focus();
      element.setSelectionRange(element.value.length, element.value.length);
    }
  }, [focus]);

  /** The list's anchor: a box under the text cursor, measured each time the list places itself. */
  function caret() {
    const bar = anchor.current;
    const field = input.current;

    return bar === null || field === null
      ? bar
      : { contextElement: bar, getBoundingClientRect: () => listPlace(bar.getBoundingClientRect(), field.getBoundingClientRect(), getComputedStyle(bar).direction === 'rtl') };
  }

  function send(next: FilterChip[], changes: IndexUrlState = {}) {
    const state = toUrlState(next);

    host.visits.defer(() => {
      visit({ ...leave, filter: state.filter, trashed: state.trashed, ...changes });
    }, waitMs);
  }

  async function submit() {
    const typed = text;
    const { tokens, words } = splitInput(typed);
    const added = await Promise.all(
      tokens.map(async (token) => {
        const parsed = parseToken(token, filters?.available ?? [], { softDeletes: resource.softDeletes }, __);

        return 'chip' in parsed ? parsed.chip : chipFromResults(parsed.lookup.filter, parsed.lookup.term, (await lookup(base, parsed.lookup.filter, parsed.lookup.term)) ?? [], __);
      }),
    );
    // A new chip replaces the one its filter had, a red one too.
    const replaced = new Set(added.filter(applied).map((chip) => chip.key));
    const next = [...latest.current.filter((chip) => !replaced.has(chip.key)), ...added];
    // The words left after Enter are the whole search, so a search a half-typed key started goes; a Resource that cannot search ignores them.
    const searched = leave.q ?? new URLSearchParams(url.split('?')[1] ?? '').get('q') ?? '';
    const changes: IndexUrlState = resource.searchable && words !== searched ? { q: words } : {};

    setChips(next);
    setOpen(false);
    onSettle(resource.searchable ? words : '');

    if (added.some(applied) || 'q' in changes) {
      send(next, changes);
    }
  }

  /** A filter puts its token in the input and lists its values; a value adds its chip at once. */
  function pick(item: Suggestion) {
    if ('text' in item) {
      onSettle(item.text);

      return;
    }

    add(item.chip);
  }

  /** A value adds its filter's chip, in place of the one it had, and sends it. */
  function add(chip: FilterChip) {
    const next = [...chips.filter((other) => other.key !== chip.key), chip];

    setChips(next);
    setOpen(false);
    onSettle('');
    send(next);
  }

  /** A form filter's Apply: its set inputs become its chip. */
  function applyForm(filter: IndexFilter, value: Record<string, string>) {
    const label = `${filter.name}: ${chipValue(value, filter, undefined, __)}`;

    add({ token: label, key: filter.key, value, label });
    // Apply had the focus and leaves with the form, so the focus goes back to the bar.
    input.current?.focus();
  }

  /** A rule filter's Apply: its rules, one JSON string, become its chip, with the builder's text until the server's comes. */
  function applyRules(filter: IndexFilter, value: string, label: string) {
    add({ token: label, key: filter.key, value, label });
    input.current?.focus();
  }

  return (
    <Combobox
      multiple
      open={shown}
      value={chips}
      inputValue={text}
      itemToStringLabel={(item: FilterChip | Suggestion) => item.label}
      onOpenChange={(next, details) => {
        // A pick decides itself whether the list stays: a filter keeps it open for its values.
        if (!next && details.reason === 'item-press') {
          details.cancel();

          return;
        }

        setOpen(next);
      }}
      onItemHighlighted={(item: FilterChip | Suggestion | undefined) => {
        highlighted.current = item;
      }}
      onValueChange={(all: (FilterChip | Suggestion)[], details) => {
        // Base UI empties a closed list's value on Escape; the bar's chips stay until removed one by one.
        if (details.reason === 'escape-key') {
          return;
        }

        const picked = all.find(isSuggestion);

        if (picked !== undefined) {
          pick(picked);

          return;
        }

        const next = all.filter((item): item is FilterChip => !isSuggestion(item));

        setChips(next);

        // Removing a red chip changes no rows.
        if (chips.some((chip) => applied(chip) && !next.includes(chip))) {
          send(next);
        }
      }}
      onInputValueChange={(next, details) => {
        // Only the person's typing changes the text; it stays until Enter.
        if (details.reason === 'input-change') {
          onType(next);
        }
      }}
    >
      <ComboboxChips ref={anchor} className="lathe-bar-box">
        <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        {chips.map((chip, index) => (
          <ComboboxChip
            key={`${String(index)}:${chip.token}`}
            data-error={applied(chip) ? undefined : ''}
            title={applied(chip) ? undefined : chip.token}
            removeLabel={__('Remove :filter filter', { filter: chipName(chip, host, __) })}
          >
            <span>{chip.error ?? chip.label}</span>
          </ComboboxChip>
        ))}
        <ComboboxChipsInput
          ref={input}
          placeholder={label}
          aria-label={label}
          aria-keyshortcuts={host.shortcut ? '/' : undefined}
          onKeyDown={(event) => {
            // A key inside an IME composition is the IME's: no pick, no chip.
            if (composing(event)) {
              event.preventBaseUIHandler();

              return;
            }

            // Enter with a form filter's form open moves into the form, whose inputs write the value.
            if (event.key === 'Enter' && shown && form !== undefined) {
              event.preventDefault();
              event.preventBaseUIHandler();
              formRef.current?.querySelector<HTMLElement>('button, input')?.focus();

              return;
            }

            // Enter on a highlighted item is Base UI's pick; otherwise it parses the whole text.
            if (event.key === 'Enter' && !(shown && highlighted.current !== undefined)) {
              event.preventDefault();
              event.preventBaseUIHandler();
              void submit();
            }
          }}
        />
        {host.shortcut ? <kbd aria-hidden="true">/</kbd> : null}
      </ComboboxChips>
      {/* The list follows the text cursor; a form filter's form, which takes its place, hangs from the
          box's own edge and width. */}
      <ComboboxContent anchor={form === undefined ? caret : anchor} className="lathe-bar-list">
        {form === undefined ? (
          <ComboboxList>
            {items.map((item, index) => (
              <ComboboxItem key={`${String(index)}:${item.label}`} value={item}>
                {item.label}
                {'text' in item ? (
                  <>
                    {' '}
                    <span className="lathe-bar-hint">{item.hint}</span>
                  </>
                ) : null}
              </ComboboxItem>
            ))}
          </ComboboxList>
        ) : form.component === 'rule-filter' ? (
          <Suspense fallback={null}>
            <RuleBuilder
              ref={formRef}
              key={form.key}
              filter={form}
              value={chips.find((chip) => applied(chip) && chip.key === form.key)?.value}
              onApply={(value, label) => {
                applyRules(form, value, label);
              }}
            />
          </Suspense>
        ) : (
          <FormFilterForm
            ref={formRef}
            key={form.key}
            filter={form}
            onApply={(value) => {
              applyForm(form, value);
            }}
          />
        )}
        {help === undefined ? null : <p className="lathe-bar-help">{help}</p>}
      </ComboboxContent>
    </Combobox>
  );
}
