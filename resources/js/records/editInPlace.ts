import { useEffect, useState, type MouseEvent } from 'react';

interface Target {
  id: string | number;
  title: string;
}

/** The page's way to open an edit form over itself; set while a Resource that edits in a modal or a sheet is on screen. */
let opener: ((uriKey: string, target: Target) => boolean) | null = null;

/**
 * Opens the record's edit form over the page when the page's Resource edits in a modal or a
 * sheet, and says whether it did. A Ctrl, Cmd, Shift or Alt click, or another button, keeps the
 * link's own way, so a new tab still gets the full edit page.
 */
export function editInPlace(uriKey: string, id: string | number, title: string, event?: MouseEvent): boolean {
  if (event !== undefined && (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
    return false;
  }

  const opened = opener?.(uriKey, { id, title }) === true;

  if (opened) {
    event?.preventDefault();
  }

  return opened;
}

/**
 * The record editInPlace opened for the page's Resource, and the close. Each page mounts the form
 * itself, so its lazy import lands in the page's own chunk rather than one shared by the pages.
 */
export function useEditInPlace(uriKey: string, editIn: 'page' | 'modal' | 'sheet' | undefined): [Target | null, () => void] {
  // It renders with the page, so the compiler's cache would only add first-load bytes.
  'use no memo';

  const [target, setTarget] = useState<Target | null>(null);

  useEffect(() => {
    if (editIn !== 'modal' && editIn !== 'sheet') {
      return undefined;
    }

    const open = (key: string, next: Target) => key === uriKey && (setTarget(next), true);
    opener = open;

    return () => {
      if (opener === open) {
        opener = null;
      }
    };
  }, [uriKey, editIn]);

  return [
    target,
    () => {
      setTarget(null);
    },
  ];
}
