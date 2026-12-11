import { draggable, dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { announce } from '@atlaskit/pragmatic-drag-and-drop-live-region';
import { router } from '@inertiajs/react';
import { __panel, toast, useLathe, useTranslation } from '@lathephp/core';
import type { KeyboardEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { IndexProps, Row } from '../types';
import type { useBoardColumns } from './useBoardColumns';

// The save and the undo stack load when the Board opens, so their chunks stay out of the list
// Orders' first load carries for the Board. They sit outside the hook because the React
// Compiler skips a function that holds an import().
const saving = () => Promise.all([import('../inlineSave'), import('../undo')]);

// A move changes the views rail's tab counts and the sidebar's badges; moves that land within
// 200 ms of each other ask for them once.
let recount: ReturnType<typeof setTimeout> | undefined;

function reloadCounts() {
  clearTimeout(recount);
  recount = setTimeout(() => {
    router.reload({ only: ['tabCounts', 'navigationBadges'] });
  }, 200);
}

type Board = NonNullable<IndexProps['table']['board']>;
type Columns = ReturnType<typeof useBoardColumns>;
/** A move's place on the undo stack: `take` runs its undo, `drop` removes it unrun, `taken` says whether it has run. */
type Entry = { take: () => void; drop: () => void; taken: () => boolean };

/** A card moves only for a user who may update the record and edit it inline, the inline cell's abilities. */
export function canMove(row: Row): boolean {
  return row.abilities.update === true && row.abilities.inlineEdit === true;
}

// One function for every card, so a render does not register the card's drag again; the drop
// reads which card from the element.
function dragCard(element: HTMLElement | null) {
  return element === null ? undefined : draggable({ element, getInitialData: () => ({ card: element.dataset.boardCard }) });
}

/**
 * Moves Board cards between columns by drag, Shift+Left/Right and the Move to menu. A move shows
 * at once, saves the board field through the inline PATCH, and joins the undo stack; a refused
 * move goes back where it was. `onSaved` hears each saved card, as the preview panel shows it.
 */
export function useCardMoves(uriKey: string, board: Board, columns: Columns, onSaved: (row: Row) => void) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const [over, setOver] = useState<{ value: string | null } | null>(null);
  // An undo or a drop runs after later renders, so it reads the columns of the latest one.
  const latest = useRef(columns);
  // Each card's saves go one after another, and a move made before the last one answered sends
  // the token that save got back, not the one the card showed when it moved.
  const queue = useRef(new Map<Row['id'], Promise<boolean>>());
  const tokens = useRef(new Map<Row['id'], { sent: string | null | undefined; got: string | null | undefined }>());
  // The undo token each move got back, by card and the column it left, which the undo back to that
  // column sends, so the server lets the card return there.
  const grants = useRef(new Map<string, string>());

  // In the commit, so a key pressed as the cards draw, before passive effects run, moves the drawn card.
  useLayoutEffect(() => {
    latest.current = columns;
  });

  // The Board asks for the save and the undo stack when it opens, so they have arrived by the
  // first move and a Ctrl+Z pressed straight after it finds the move on the stack.
  useEffect(() => {
    void saving();
  }, []);

  // A page the user left for another loads its own counts; the recount would reload that page.
  useEffect(
    () => () => {
      clearTimeout(recount);
    },
    [],
  );

  function labelOf(value: string | null): string {
    return value === null ? 'No value' : (latest.current.columns.find((column) => column.value === value)?.label ?? '');
  }

  async function move(row: Row, to: string | null, focus: boolean, undoing: boolean): Promise<void> {
    let moved: ReturnType<Columns['move']>;
    flushSync(() => {
      moved = latest.current.move(row.id, to);
    });

    // An undo still saves the old value when a search or a filter has taken the card off the Board.
    if (moved === undefined && !undoing) {
      return;
    }

    // The card now sits in another column, a new element, so the focus follows it there.
    if (focus) {
      document.querySelector<HTMLElement>(`[data-board-card="${CSS.escape(String(row.id))}"]`)?.focus();
    }

    const loading = saving();
    const from = moved?.from;
    // The move joins the undo stack once its code loads, not when it saves, so a Ctrl+Z pressed
    // while it saves takes this move back, after the save answers, and not the edit before it.
    const entry =
      undoing || moved === undefined
        ? undefined
        : loading.then(([, { pushUndo, dropUndo }]) => {
            let taken = false;
            const undo = async () => {
              taken = true;

              // Its toast goes too, so an Undo left on screen is always one that still works.
              for (const shown of __panel.toasts.get()) {
                if (shown.action?.onClick === take) {
                  __panel.dismissToast(shown.id);
                }
              }

              if (await done) {
                await move(row, from ?? null, false, true);
              }
            };

            const take = pushUndo(undo);

            return {
              take,
              drop: () => {
                dropUndo(undo);
              },
              taken: () => taken,
            };
          });
    const done = (queue.current.get(row.id) ?? Promise.resolve(true)).then(() => save(row, to, moved, undoing, loading, entry));
    queue.current.set(row.id, done);
    await done;
  }

  /** Saves a move and says whether the server took it. */
  async function save(row: Row, to: string | null, moved: ReturnType<Columns['move']>, undoing: boolean, loading: ReturnType<typeof saving>, entry: Promise<Entry> | undefined): Promise<boolean> {
    try {
      const [{ patchField }, { lastToken }] = await loading;
      // A move sends the card's token, which a save from this tab has already updated, as a cell
      // does; an undo sends the token this tab's last save returned, as a cell's undo does.
      const shown = moved?.row.updatedAt;
      const last = tokens.current.get(row.id);
      const token = undoing ? lastToken(`${uriKey}/${String(row.id)}`) : last !== undefined && last.sent === shown ? last.got : shown;
      const grant = undoing ? grants.current.get(`${String(row.id)}/${String(to)}`) : undefined;
      const reply = await patchField({ apiPath, uriKey, rowId: row.id, key: board.field.key }, to, token, grant === undefined ? {} : { _undo: grant });

      if (reply !== null) {
        tokens.current.set(row.id, { sent: token, got: reply.updatedAt });

        if (!undoing && reply.undo !== undefined) {
          grants.current.set(`${String(row.id)}/${String(moved?.from ?? null)}`, reply.undo);
        }
        latest.current.saved(row.id, reply.fields, reply.updatedAt);
        onSaved({ ...row, cells: { ...row.cells, ...reply.fields }, updatedAt: reply.updatedAt });
        reloadCounts();
      }

      // Announcements stay in English.
      announce(`${row.title} moved to ${labelOf(to)}`);

      const handle = await entry;

      // A move taken back while it saved offers no Undo of its own; "Change undone" follows.
      if (handle === undefined) {
        toast.success(__('Change undone'));
      } else if (!handle.taken()) {
        const value = reply?.fields[board.field.key]?.display ?? labelOf(to);

        toast.success(reply?.toast ?? __(':field changed to :value.', { field: board.field.label, value }), { action: { label: __('Undo'), onClick: handle.take } });
      }

      return true;
    } catch (failure) {
      if (moved !== undefined) {
        latest.current.putBack(moved);
      }
      // A refused move leaves the stack, so the next Ctrl+Z takes back the edit before it.
      void entry?.then(
        (handle) => {
          handle.drop();
        },
        () => undefined,
      );
      // A save whose code failed to load has no reply to read the reason from.
      toast.error(
        await loading.then(
          ([{ refusalOf }]) => refusalOf(failure, __),
          () => __('Something went wrong. Please try again.'),
        ),
      );

      return false;
    }
  }

  function step(row: Row, from: string | null, by: number) {
    const at = latest.current.columns.findIndex((column) => column.value === from);
    const target = latest.current.columns[at + by];

    if (target !== undefined) {
      void move(row, target.value, true, false);
    }
  }

  function drop(card: string, to: string | null) {
    const row = latest.current.columns.flatMap((column) => column.rows).find((each) => String(each.id) === card);

    if (row !== undefined) {
      void move(row, to, false, false);
    }
  }

  return {
    /** The card's drag and its Shift+Left/Right; a card the user may not move gets neither. */
    cardProps: (row: Row, column: string | null) =>
      canMove(row)
        ? {
            ref: dragCard,
            onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
              if (!event.shiftKey || event.target !== event.currentTarget || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) {
                return;
              }

              event.preventDefault();
              event.stopPropagation();
              // Right is the next column, or the one before it in a right-to-left page, as the grid's arrows are.
              step(row, column, (event.key === 'ArrowRight') === (document.dir !== 'rtl') ? 1 : -1);
            },
          }
        : {},
    /** Registers a column as a drop target; a card dropped there moves to its value. */
    dropTarget: (value: string | null) => (element: HTMLElement | null) =>
      element === null
        ? undefined
        : dropTargetForElements({
            element,
            canDrop: ({ source }) => typeof source.data.card === 'string',
            onDragEnter: () => {
              setOver({ value });
            },
            onDragLeave: () => {
              setOver(null);
            },
            onDrop: ({ source }) => {
              setOver(null);
              drop(String(source.data.card), value);
            },
          }),
    isOver: (value: string | null) => over !== null && over.value === value,
    /** Moves the card to the column chosen in its Move to menu. */
    moveTo: (row: Row, to: string | null) => {
      void move(row, to, true, false);
    },
  };
}
