import { Suspense, useEffect, useState, type MouseEvent } from 'react';
import { lazyNamed } from '../lib/lazy';

// The dialog, the sheet and the form load on the first Edit, so a list's first load leaves them out.
const EditSurface = lazyNamed(() => import('./EditSurface').then((module) => module.EditSurface));

/** The page's way to open an edit form over itself; set while a Resource that edits in a modal or a sheet is on screen. */
let opener: ((uriKey: string, id: string | number, title: string) => boolean) | null = null;

/**
 * Opens the record's edit form over the page when the page's Resource edits in a modal or a
 * sheet, and says whether it did. A Ctrl, Cmd, Shift or Alt click, or another button, keeps the
 * link's own way, so a new tab still gets the full edit page.
 */
export function editInPlace(uriKey: string, id: string | number, title: string, event?: MouseEvent): boolean {
  if (event !== undefined && (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) {
    return false;
  }

  const opened = opener?.(uriKey, id, title) === true;

  if (opened) {
    event?.preventDefault();
  }

  return opened;
}

interface EditInPlaceProps {
  uriKey: string;
  singularLabel: string;
  editIn: 'page' | 'modal' | 'sheet' | undefined;
}

/** The edit dialog or sheet of the page's Resource, which editInPlace opens. */
export function EditInPlace({ uriKey, singularLabel, editIn }: EditInPlaceProps) {
  // It renders once per open, so the compiler's cache would only add first-load bytes.
  'use no memo';

  const [target, setTarget] = useState<{ id: string | number; title: string } | null>(null);

  useEffect(() => {
    if (editIn !== 'modal' && editIn !== 'sheet') {
      return undefined;
    }

    const open = (key: string, id: string | number, title: string) => {
      if (key !== uriKey) {
        return false;
      }

      setTarget({ id, title });

      return true;
    };
    opener = open;

    return () => {
      if (opener === open) {
        opener = null;
      }
    };
  }, [uriKey, editIn]);

  return target === null ? null : (
    <Suspense fallback={null}>
      <EditSurface
        uriKey={uriKey}
        singularLabel={singularLabel}
        id={target.id}
        title={target.title}
        sheet={editIn === 'sheet'}
        onClose={() => {
          setTarget(null);
        }}
      />
    </Suspense>
  );
}
