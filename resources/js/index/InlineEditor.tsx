import { useTranslation } from '@lathephp/core';
import { Suspense, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { DatePicker } from '../fields/date/lazy';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/input';
import { SelectMenu } from '../components/ui/SelectMenu';
import { SelectBadge, styled } from '../fields/choice/SelectFields';
import type { Cell, FieldSchema } from '../fields/types';
import { IndexField, stringValue } from '../fields/registry';
import { composing } from '../lib/keys';
import { isBelongsToValue } from '../fields/relation/BelongsToField';
import { BelongsToForm, MorphToForm } from '../fields/relation/lazy';
import { isMorphToValue } from '../fields/relation/MorphToField';

// A cell's save loads with its editor.
export { commit, tokenOf, undo, type InlineSave } from './inlineSave';

interface Option {
  value: string;
  label: string;
}

export interface InlineEditorProps {
  uriKey: string;
  rowId: string | number;
  column: FieldSchema;
  cell: Cell;
  /** The id of the server's message under the cell, while there is one. */
  describedBy: string | undefined;
  /** Whether the server refused the value the editor holds. */
  invalid: boolean;
  /** Saves a value; the cell shows `shown` until the reply. */
  onCommit: (value: unknown, shown?: Cell, extra?: Record<string, unknown>) => void;
  /** Leaves edit mode; `next` moves the cursor one cell on, as Tab does. */
  onClose: (next?: boolean) => void;
}

/**
 * The control of a cell in edit mode, loaded on the first edit: a select opens its list at once,
 * a text or number input saves on Enter or Tab, a belongsTo or morphTo picker saves on the record
 * picked. Escape leaves without saving.
 */
export function InlineEditor({ uriKey, rowId, column, cell, describedBy, invalid, onCommit, onClose }: InlineEditorProps) {
  const { __ } = useTranslation();
  const [text, setText] = useState(stringValue(cell.value));
  const [many, setMany] = useState<string[]>(Array.isArray(cell.value) ? cell.value.map(stringValue) : []);
  // A morphTo type chosen but no record picked yet; undefined while there is none.
  const [morphDraft, setMorphDraft] = useState<unknown>(undefined);
  // Enter, Tab or Escape ends a text edit; the blur as the input leaves the page must not save again.
  const done = useRef(false);
  // A select refused by the server comes back with its list closed; its trigger takes the focus.
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (invalid) {
      menu.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
    }
  }, [invalid]);
  // A record whose options closure takes it brings its own list; the column's is every option.
  const options = cell.options ?? (column.options as Option[] | undefined) ?? [];
  const common = { 'aria-label': column.label, 'aria-describedby': describedBy, 'aria-invalid': invalid || undefined, size: 'sm' as const, className: 'max-w-full' };

  // Escape in a picker leaves the cell as it was.
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  }

  if (column.component === 'multi-select-field') {
    const before = Array.isArray(cell.value) ? cell.value.map(stringValue) : [];

    return (
      // The list is portaled, but its keys still pass here through React; Escape marks a cancel.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape from the trigger inside
      <div
        ref={menu}
        onKeyDownCapture={(event) => {
          done.current ||= event.key === 'Escape';
        }}
        onKeyDown={escape}
      >
        <SelectMenu
          multiple
          defaultOpen={!invalid}
          {...common}
          value={many}
          options={options}
          onChange={setMany}
          // The choices save together as the list closes, unless Escape closed it.
          onOpenChange={(open) => {
            if (!open) {
              if (!done.current && many.join() !== before.join()) {
                onCommit(many);
              }

              onClose();
            }
          }}
        />
      </div>
    );
  }

  if (column.component === 'select-field') {
    return (
      // After a refusal the list stays closed on the focused trigger, so the message shows whole;
      // Escape on that closed trigger leaves the cell.
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape from the trigger inside
      <div ref={menu} onKeyDown={escape}>
        <SelectMenu
          defaultOpen={!invalid}
          {...common}
          {...(!styled(column) ? {} : { display: (value: string) => <SelectBadge field={column} value={value} /> })}
          value={stringValue(cell.value)}
          // A column that cannot hold null offers no blank choice.
          options={column.nullable ? [{ value: '', label: '—' }, ...options] : options}
          onChange={(value) => {
            onCommit(value);
            onClose();
          }}
          onOpenChange={(open) => {
            if (!open) {
              onClose();
            }
          }}
        />
      </div>
    );
  }

  if (column.component === 'belongs-to-field' || column.component === 'morph-to-field') {
    const picker = { id: `${String(rowId)}-${column.key}-picker`, describedBy, invalid, disabled: false, record: { uriKey, id: rowId } };

    return (
      // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape from the picker inside
      <div onKeyDown={escape}>
        <label htmlFor={picker.id} className="sr-only">
          {column.label}
        </label>
        <Suspense fallback={<div className="h-8" aria-hidden="true" />}>
          {column.component === 'belongs-to-field' ? (
            <BelongsToForm
              {...picker}
              field={{ ...column, value: cell.value }}
              value={cell.value}
              onChange={(picked) => {
                onCommit(isBelongsToValue(picked) ? picked.value : null, { value: picked, display: isBelongsToValue(picked) ? picked.display : '' });
                onClose();
              }}
            />
          ) : (
            <MorphToForm
              {...picker}
              field={{ ...column, value: cell.value }}
              value={morphDraft === undefined ? cell.value : morphDraft}
              onChange={(picked) => {
                // A new type alone saves nothing: the cell waits for a record of that type.
                if (isMorphToValue(picked) && picked.id !== null) {
                  onCommit(picked.id, { value: picked, display: picked.display ?? '' }, { type: picked.type });
                  onClose();
                } else {
                  setMorphDraft(picked);
                }
              }}
            />
          )}
        </Suspense>
      </div>
    );
  }

  if (column.component === 'date-field' || column.component === 'date-time-field') {
    const dated = column.component === 'date-time-field';
    // A dateTime picks from the day in the user's zone, which the UTC value may not share.
    const current = dated ? (cell.localValue ?? '') : stringValue(cell.value);
    // The record keeps its own time of day, seconds and all; an empty one starts at midnight.
    const clock = current.slice(11, 19) || '00:00';
    // An outlined field like the select editor's, showing the value as the cell does at rest.
    const trigger = (
      <Button
        variant="outline"
        size="sm"
        aria-label={column.label}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        className="w-full justify-start font-normal aria-expanded:border-focus aria-expanded:bg-card aria-expanded:ring-1 aria-expanded:ring-focus"
      >
        {/* No calendar icon: a moment in a column sized to it at rest would not fit beside one. */}
        <span className="min-w-0 truncate">{stringValue(cell.value) === '' ? <span className="text-muted-foreground">{__('Pick a date')}</span> : <IndexField field={column} cell={cell} />}</span>
      </Button>
    );

    return (
      <Suspense fallback={trigger}>
        <DatePicker
          open
          onOpenChange={(open) => {
            if (!open) {
              onClose();
            }
          }}
          trigger={trigger}
          align="start"
          value={current}
          time={false}
          onPick={(day) => {
            onCommit(dated ? `${day}T${clock}` : day);
            onClose();
          }}
          onTime={() => undefined}
          onClear={
            column.nullable
              ? () => {
                  onCommit(null);
                  onClose();
                }
              : undefined
          }
        />
      </Suspense>
    );
  }

  const numeric = column.component === 'number-field' || column.component === 'currency-field';
  function finish(save: boolean, next = false) {
    if (done.current) {
      return;
    }

    done.current = true;

    if (save && text !== stringValue(cell.value)) {
      onCommit(text);
    }

    onClose(next);
  }

  return (
    <Input
      // The edit opened from the keys or a double-click, so the input takes the focus at once.
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      aria-label={column.label}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      type={numeric ? 'number' : 'text'}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onKeyDown={(event) => {
        // An Enter or an Escape inside an IME composition confirms or cancels the composed text, not the edit.
        if (!composing(event) && (event.key === 'Enter' || event.key === 'Tab' || event.key === 'Escape')) {
          event.preventDefault();
          finish(event.key !== 'Escape', event.key === 'Tab');
        }
      }}
      onBlur={() => {
        finish(true);
      }}
      // As wide as its text, never narrower than the cell: a cut cell edits its whole text over the
      // next column, whose width the grid holds while a cell edits. On a phone the next columns are
      // the ones the user reads beside it, so the editor keeps to its cell and its text scrolls.
      style={{ width: `max(100%, ${String(Math.min(text.length, 46) + 2)}ch)` }}
      className="relative z-10 h-8 max-md:w-full!"
    />
  );
}
