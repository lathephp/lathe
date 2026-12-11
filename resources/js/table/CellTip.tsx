import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A list cell's tooltip. It shows under its cell while the cell is hovered or has the cell
 * cursor, and Escape hides it; the cell names it as its description for a screen reader.
 */
export function CellTip({ text }: { text: string }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  // Where the tip sits: under its cell, or above it once it would leave the window; and at the
  // cell content's start edge, or its end edge for an end-aligned cell such as a sum.
  const [at, setAt] = useState<{ top?: number; bottom?: number; left?: number; right?: number; above: number } | null>(null);

  useEffect(() => {
    const cell = anchor.current?.closest('td');

    if (cell == null) {
      return;
    }

    const show = () => {
      const rect = cell.getBoundingClientRect();
      const style = getComputedStyle(cell);
      const rtl = style.direction === 'rtl';
      // The edge the content hugs: the right of a right- or end-aligned cell, or of any but a left- or end-aligned one right to left.
      const right = rtl ? style.textAlign !== 'left' && style.textAlign !== 'end' : style.textAlign === 'right' || style.textAlign === 'end';
      // The tip is 24rem wide at most, so it keeps 8 px inside the window either way.
      const edge = right
        ? { right: Math.max(8, window.innerWidth - rect.right + parseFloat(style.paddingRight || '0')) }
        : { left: Math.max(8, Math.min(rect.left + parseFloat(style.paddingLeft || '0'), window.innerWidth - 8 - 384)) };
      setAt({ top: rect.bottom + 4, ...edge, above: window.innerHeight - rect.top + 4 });
    };
    const hide = () => {
      setAt(null);
    };
    const escape = (event: KeyboardEvent) => {
      // An open tip takes the Escape, so it does not also clear the ticked rows.
      if (event.key === 'Escape' && document.getElementById(id)?.hidden === false) {
        event.stopPropagation();
        hide();
      }
    };
    const events = [
      ['mouseenter', show],
      ['mouseleave', hide],
      ['focus', show],
      ['blur', hide],
      ['keydown', escape],
    ] as const;

    cell.setAttribute('aria-describedby', id);
    events.forEach(([name, listener]) => {
      cell.addEventListener(name, listener as EventListener);
    });

    return () => {
      cell.removeAttribute('aria-describedby');
      events.forEach(([name, listener]) => {
        cell.removeEventListener(name, listener as EventListener);
      });
    };
  }, [id]);

  // A tip that would end past the window's bottom opens above its cell.
  useLayoutEffect(() => {
    if (at?.top !== undefined && (tip.current?.getBoundingClientRect().bottom ?? 0) > window.innerHeight - 8) {
      setAt({ ...at, top: undefined, bottom: at.above });
    }
  }, [at]);

  // The cell holds only an empty anchor, so its text stays its value; the tip sits on the body,
  // where the cell's own clipping does not cut it.
  return (
    <span ref={anchor} hidden>
      {createPortal(
        <span ref={tip} role="tooltip" id={id} hidden={at === null} style={at === null ? undefined : { top: at.top, bottom: at.bottom, left: at.left, right: at.right }} className="cn-tooltip-content fixed z-50 max-w-96 bg-foreground wrap-anywhere text-background">
          {text}
        </span>,
        document.body,
      )}
    </span>
  );
}
