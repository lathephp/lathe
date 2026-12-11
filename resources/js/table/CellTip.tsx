import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A list cell's tooltip. It shows under its cell while the cell is hovered or has the cell
 * cursor, and Escape hides it; the cell names it as its description for a screen reader.
 */
export function CellTip({ text }: { text: string }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    const cell = anchor.current?.closest('td');

    if (cell == null) {
      return;
    }

    const show = () => {
      const rect = cell.getBoundingClientRect();
      // The tip is 24rem wide at most, so it starts far enough left to end 8 px inside the window.
      setAt({ top: rect.bottom + 4, left: Math.max(8, Math.min(rect.left, window.innerWidth - 8 - 384)) });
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

  // The cell holds only an empty anchor, so its text stays its value; the tip sits on the body,
  // where the cell's own clipping does not cut it.
  return (
    <span ref={anchor} hidden>
      {createPortal(
        <span role="tooltip" id={id} hidden={at === null} style={at ?? undefined} className="cn-tooltip-content fixed z-50 max-w-96 bg-foreground wrap-anywhere text-background">
          {text}
        </span>,
        document.body,
      )}
    </span>
  );
}
