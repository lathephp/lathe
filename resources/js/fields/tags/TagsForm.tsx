import { useTranslation } from '@lathephp/core';
import { X } from 'lucide-react';
import { useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/input';
import { stringsOf } from '../choice/options';
import type { FormFieldProps } from '../registry';

/** The tags with the new ones added: each trimmed, empty ones dropped, the first of a repeat kept. */
function withTags(tags: string[], added: string[]): string[] {
  return added.map((tag) => tag.trim()).reduce((list, tag) => (tag === '' || list.includes(tag) ? list : [...list, tag]), tags);
}

/** Free typed tags as chips, over a text input that adds one on Enter or at a comma. */
export function TagsForm({ field, value, onChange, id, describedBy, invalid, disabled }: FormFieldProps) {
  const { __ } = useTranslation();
  const [draft, setDraft] = useState('');
  const tags = stringsOf(value);
  const separators = [',', ...(typeof field.separator === 'string' && field.separator !== '' ? [field.separator] : [])];
  const split = (text: string) => separators.reduce((parts, separator) => parts.flatMap((part) => part.split(separator)), [text]);

  const add = (added: string[]) => {
    const next = withTags(tags, added);

    if (next.length !== tags.length) {
      onChange(next);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      // Enter adds the tag; it never submits the form.
      event.preventDefault();
      add([draft]);
      setDraft('');
    } else if (event.key === 'Backspace' && draft === '' && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    add(split(draft + event.clipboardData.getData('text')));
    setDraft('');
  };

  return (
    // The chips share the input's row, so the first tag, which a click on Run can add on blur,
    // adds no height and leaves the footer under the pointer.
    <div className="flex flex-wrap items-center gap-1">
      {tags.length > 0 && (
        <ul className="flex max-w-full min-w-0 flex-wrap gap-1">
          {tags.map((tag) => (
            <li key={tag} className="max-w-full min-w-0">
              {/* A long tag is cut short in its row, so its remove button stays on screen. */}
              <Badge variant="secondary" className="max-w-full">
                <span className="truncate" title={tag}>
                  {tag}
                </span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="size-4 shrink-0"
                  aria-label={__('Remove :item', { item: tag })}
                  disabled={disabled}
                  onClick={() => {
                    onChange(tags.filter((other) => other !== tag));
                  }}
                >
                  <X aria-hidden className="size-3" />
                </Button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <Input
        id={id}
        value={draft}
        placeholder={field.placeholder ?? undefined}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={field.required === true || undefined}
        disabled={disabled}
        onChange={(event) => {
          // A typed comma or separator ends a tag; the text after it stays in the input.
          const parts = split(event.target.value);
          setDraft(parts.pop() ?? '');
          add(parts);
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        // Text typed without Enter is a tag too: a click on Run blurs the input first.
        onBlur={() => {
          if (draft.trim() !== '') {
            add([draft]);
            setDraft('');
          }
        }}
        className="min-w-32 flex-1"
      />
    </div>
  );
}
