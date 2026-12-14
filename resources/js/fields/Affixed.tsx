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

// The box draws the border, shadow and focus ring, so the input inside drops its own. Its start padding
// shrinks beside a prefix and its end padding beside a suffix, which carry the space themselves.
const box =
  'flex h-9 w-full min-w-0 items-center rounded-(--lathe-control-radius) border border-input bg-transparent text-base shadow-xs transition-[color,box-shadow] md:text-sm dark:bg-input/30 ' +
  'focus-within:border-ring focus-within:ring-2 focus-within:ring-focus has-[[aria-invalid=true]]:border-destructive has-[[aria-invalid=true]]:ring-destructive/20 has-disabled:opacity-50 ' +
  '[&>input]:h-full [&>input]:rounded-none [&>input]:border-0 [&>input]:bg-transparent [&>input]:shadow-none [&>input]:ring-0 dark:[&>input]:bg-transparent [&>span+input]:ps-1.5 [&>input:has(+span)]:pe-1.5';

/**
 * Draws a field's prefix and suffix inside the border around its input. The suffix follows the input in
 * the DOM and both take start and end spacing, so a right-to-left page puts it on the input's left.
 * A field with neither gets its input back unwrapped.
 */
export function Affixed({ field, children }: { field: FieldSchema; children: ReactNode }) {
  const prefix = affix(field.prefix);
  const suffix = affix(field.suffix);

  if (prefix === '' && suffix === '') {
    return children;
  }

  return (
    <div data-slot="affixed" className={box}>
      {prefix !== '' && <span className="shrink-0 ps-2.5 text-muted-foreground select-none">{prefix}</span>}
      {children}
      {suffix !== '' && <span className="shrink-0 pe-2.5 text-muted-foreground select-none">{suffix}</span>}
    </div>
  );
}
