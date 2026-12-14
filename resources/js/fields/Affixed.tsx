import type { ReactNode } from 'react';
import type { FieldSchema } from './types';

function affix(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** A value with its prefix before it and its suffix after it, each set off by one space; an empty value stays empty. */
export function withAffixes(field: FieldSchema, text: string): string {
  const prefix = affix(field.prefix);
  const suffix = affix(field.suffix);

  return text === '' ? text : [prefix, text, suffix].filter((part) => part !== '').join(' ');
}

/** What the input inside an affix box adds to its own props; nothing when the field has no affix. */
export interface AffixedControl {
  'data-slot'?: string;
  className?: string;
}

const addon = 'cn-input-group-addon flex shrink-0 items-center select-none';

/**
 * Draws a field's prefix and suffix inside the border around its input, with the style's input-group
 * rules, so the box has the height, colours and focus ring of the style's inputs, and the input's
 * padding shrinks on the side of an affix (the style reads each affix's data-align). The suffix follows
 * the input in the DOM and both take start and end spacing, so a right-to-left page puts it on the
 * input's left. A field with neither gets its input back unwrapped, with no extra props.
 */
export function Affixed({ field, children }: { field: FieldSchema; children: (control: AffixedControl) => ReactNode }) {
  const prefix = affix(field.prefix);
  const suffix = affix(field.suffix);

  if (prefix === '' && suffix === '') {
    return children({});
  }

  return (
    <div data-slot="affixed" className="cn-input-group relative flex w-full min-w-0 items-center">
      {prefix !== '' && (
        <span data-align="inline-start" className={`${addon} cn-input-group-addon-align-inline-start`}>
          {prefix}
        </span>
      )}
      {children({ 'data-slot': 'input-group-control', className: 'cn-input-group-input h-full flex-1' })}
      {suffix !== '' && (
        <span data-align="inline-end" className={`${addon} cn-input-group-addon-align-inline-end`}>
          {suffix}
        </span>
      )}
    </div>
  );
}
