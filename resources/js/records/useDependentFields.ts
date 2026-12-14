import { request, toast, useTranslation } from '@lathephp/core';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FieldSchema, FormFieldData } from '../fields/types';

/** What the server changed on one field for this form. */
export interface FieldPatchData {
  visible?: boolean;
  value?: unknown;
  options?: { value: string; label: string }[];
  readonly?: boolean;
  required?: boolean;
  /** A date's bounds; null lifts one. */
  min?: string | null;
  max?: string | null;
}

interface Answer {
  patches: Record<string, FieldPatchData>;
  changed: Record<string, unknown>;
}

interface LookupReply extends Answer {
  /** By repeater key, then row index: the answer for one row, sent when the lookup named rows. */
  rows?: Record<string, Record<string, Answer>>;
}

/** A repeater row to ask about: its sub-fields whose dependsOn watches a sibling that changed. */
export interface RowTarget {
  field: string;
  index: number;
  fields: string[];
}

/** The browser waits this long after the last change before it asks. */
export const DEPENDENCY_DEBOUNCE = 300;

/** At most this many fields per lookup. */
const MAX_FIELDS = 20;

/** What a lookup sends and where: the form's own request, built from the fields to ask about. */
export interface LookupRequest {
  url: string;
  method: 'POST' | 'PATCH';
  body: unknown;
}

interface Options {
  /** Builds the request for the fields and rows to ask about, the attributes that moved, and the values and typed paths at send time. */
  request: (targets: string[], moved: string[], values: Record<string, unknown>, dirty: string[], rows: RowTarget[]) => LookupRequest;
  fields: FormFieldData[];
  values: Record<string, unknown>;
  /** The attributes the user typed in, and row cells by path (items.1.price); the server never overwrites them. */
  dirty: ReadonlySet<string>;
  /** Apply the values the server set, without marking them typed. */
  apply: (values: Record<string, unknown>) => void;
  /** Apply the values the server set in one repeater row, without marking them typed. */
  applyRow?: (attribute: string, index: number, values: Record<string, unknown>) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The sub-fields of one repeater row: the repeater's, or those of the row's block. */
function subFieldsOf(field: FieldSchema, row: Record<string, unknown>): FieldSchema[] {
  if (field.mode === 'repeatables') {
    const blocks = Array.isArray(field.blocks) ? (field.blocks as { key: string; fields: FieldSchema[] }[]) : [];

    return blocks.find((block) => block.key === row.type)?.fields ?? [];
  }

  return Array.isArray(field.fields) ? (field.fields as FieldSchema[]) : [];
}

const watched = (field: FieldSchema): string[] => (Array.isArray(field.dependsOn) ? (field.dependsOn as string[]) : []);

/** The rows with one row's values merged in; the rows as they were when that row is gone. */
export function withRowValues(rows: unknown, index: number, values: Record<string, unknown>): unknown {
  if (!Array.isArray(rows) || !isRecord(rows[index])) {
    return rows;
  }

  return rows.map((row: unknown, at) => (at === index && isRecord(row) ? { ...row, ...values } : row));
}

/**
 * The typed paths after a change to one field: the field itself, and for repeater rows the
 * cells the change edited (items.1.price). A row that moved takes its typed paths along and a
 * removed row drops them, so a path never guards another row. A move or a removal keeps each
 * row object; an edit makes a new one at the same index.
 */
export function typedPaths(dirty: ReadonlySet<string>, attribute: string, before: unknown, after: unknown): Set<string> {
  const next = new Set(dirty).add(attribute);

  if (!Array.isArray(before) || !Array.isArray(after)) {
    return next;
  }

  const prefix = `${attribute}.`;
  const rowPaths = [...dirty].filter((path) => path.startsWith(prefix));
  rowPaths.forEach((path) => next.delete(path));
  const taken = new Set<number>();

  after.forEach((row: unknown, index) => {
    let from = before.findIndex((was: unknown, at) => was === row && !taken.has(at));
    const was: unknown = before[index];

    if (from === -1 && after.length === before.length && isRecord(row) && isRecord(was)) {
      from = index;
      Object.keys(row)
        .filter((cell) => row[cell] !== was[cell])
        .forEach((cell) => next.add(`${prefix}${String(index)}.${cell}`));
    }

    if (from !== -1) {
      taken.add(from);
      const old = `${prefix}${String(from)}.`;
      rowPaths.filter((path) => path.startsWith(old)).forEach((path) => next.add(`${prefix}${String(index)}.${path.slice(old.length)}`));
    }
  });

  return next;
}

/**
 * Ask the server about the fields whose dependsOn watches a value that just changed, 300 ms
 * after the last change. A failed lookup keeps every field as it was and toasts with Retry.
 */
export function useDependentFields({ request: build, fields, values, dirty, apply, applyRow }: Options): Record<string, FieldPatchData> {
  const { __ } = useTranslation();
  const [patches, setPatches] = useState<Record<string, FieldPatchData>>({});
  const previous = useRef(values);
  const latest = useRef({ fields, dirty, apply, applyRow, values, build });
  // Lookups are numbered as they leave, and each field remembers the newest one that asked about it
  // or changed it, a field a change led on to included: a reply that answers late, for an older
  // value, changes only the fields no newer lookup has.
  const sent = useRef(0);
  const asked = useRef(new Map<string, number>());
  // Each repeater counts the moves and removals of its rows: a row's answer is dropped once its
  // rows moved after it was asked, since the index it names may hold another row by then.
  const reshaped = useRef(new Map<string, number>());
  // What the changes inside the current wait asked about, so a later edit in the same wait adds
  // to the lookup instead of replacing it: watched attributes that moved, and rows by repeater
  // key and index.
  const waiting = useRef({ moved: new Set<string>(), rows: new Map<string, RowTarget>() });

  useLayoutEffect(() => {
    latest.current = { fields, dirty, apply, applyRow, values, build };
  });

  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = values;
    // A form still loading has no values to compare, so its opening values are not a change.
    if (Object.keys(before).length === 0) {
      return undefined;
    }

    const watches = (field: FormFieldData, attribute: string) => Array.isArray(field.dependsOn) && (field.dependsOn as string[]).includes(attribute);
    // Only the moved values some field watches: another field typed in the same wait asks nothing.
    Object.keys(values)
      .filter((attribute) => values[attribute] !== before[attribute] && latest.current.fields.some((field) => watches(field, attribute)))
      .forEach((attribute) => waiting.current.moved.add(attribute));
    const rows = waiting.current.rows;

    // A row asks when an edit changed a sibling one of its sub-fields watches. An added, moved
    // or removed row asks nothing: its cells are as they were.
    for (const field of latest.current.fields) {
      const after = values[field.attribute];
      const prior = before[field.attribute];

      if (after === prior || !Array.isArray(after) || !Array.isArray(prior)) {
        continue;
      }

      if (after.length !== prior.length || after.some((row: unknown, index) => row !== prior[index] && prior.includes(row))) {
        reshaped.current.set(field.attribute, (reshaped.current.get(field.attribute) ?? 0) + 1);
        // A row waiting to ask may sit at another index now.
        [...rows.keys()].filter((at) => rows.get(at)?.field === field.key).forEach((at) => rows.delete(at));
        continue;
      }

      after.forEach((row: unknown, index) => {
        const was: unknown = prior[index];

        if (row !== was && isRecord(row) && isRecord(was)) {
          const subs = subFieldsOf(field, row).filter((sub) => watched(sub).some((attribute) => row[attribute] !== was[attribute]));

          if (subs.length > 0) {
            const at = `${field.key}.${String(index)}`;
            const asking = new Set([...(rows.get(at)?.fields ?? []), ...subs.map((sub) => sub.key)]);
            rows.set(at, { field: field.key, index, fields: [...asking] });
          }
        }
      });
    }

    if (waiting.current.moved.size === 0 && rows.size === 0) {
      return undefined;
    }

    // A Retry asks again about the same fields and rows, with the values the form holds when it is clicked.
    function lookup(moved: string[], targets: string[], rows: RowTarget[], shapes: Map<string, number>) {
      const byKey = new Map(latest.current.fields.map((field) => [field.key, field.attribute]));
      const number = ++sent.current;
      targets.forEach((key) => asked.current.set(key, number));
      const current = (key: string) => (asked.current.get(key) ?? 0) <= number;

      const repeaters = new Map(latest.current.fields.map((field) => [field.key, field]));
      // A row still at its index: none once its repeater's rows moved or shrank since the change.
      const rowOf = (target: RowTarget) => {
        const repeater = repeaters.get(target.field);
        const rowsNow = repeater === undefined ? undefined : latest.current.values[repeater.attribute];
        const row: unknown = Array.isArray(rowsNow) ? rowsNow[target.index] : undefined;
        const current = repeater !== undefined && (reshaped.current.get(repeater.attribute) ?? 0) === shapes.get(target.field);

        return current && isRecord(row) ? { repeater, row } : undefined;
      };
      // What each row's sub-fields watch, as asked: an answer for a row that has changed since is dropped.
      const askedRows = rows.flatMap((target) => {
        const found = rowOf(target);

        if (found === undefined) {
          return [];
        }

        const subs = subFieldsOf(found.repeater, found.row).filter((sub) => target.fields.includes(sub.key));
        const watching = [...new Set(subs.flatMap(watched))];

        return [{ target, watching: Object.fromEntries(watching.map((attribute) => [attribute, found.row[attribute]])) }];
      });

      // A Retry after the rows moved has nothing left to ask.
      if (targets.length === 0 && askedRows.length === 0) {
        return;
      }

      const { url, method, body } = latest.current.build(
        targets,
        moved,
        latest.current.values,
        [...latest.current.dirty],
        askedRows.map(({ target }) => target),
      );

      request<LookupReply>(url, { method, toastOnError: false, body }).then(
        (reply) => {
          if (reply === null) {
            return;
          }

          const patched = Object.entries(reply.patches).filter(([key]) => current(key));
          const changed = Object.entries(reply.changed).filter(([key]) => current(key));
          patched.forEach(([key]) => asked.current.set(key, number));
          setPatches((shown) => ({ ...shown, ...Object.fromEntries(patched) }));
          latest.current.apply(Object.fromEntries(changed.map(([key, value]) => [byKey.get(key) ?? key, value])));

          askedRows.forEach(({ target, watching }) => {
            const answer = reply.rows?.[target.field]?.[String(target.index)];
            const found = rowOf(target);

            if (answer === undefined || found === undefined || Object.entries(watching).some(([attribute, value]) => found.row[attribute] !== value)) {
              return;
            }

            const prefix = `${found.repeater.attribute}.${String(target.index)}.`;
            const attributes = new Map(subFieldsOf(found.repeater, found.row).map((sub) => [sub.key, sub.attribute]));
            const filled = Object.entries(answer.changed)
              .map(([key, value]) => [attributes.get(key) ?? key, value] as const)
              .filter(([attribute]) => !latest.current.dirty.has(`${prefix}${attribute}`));

            if (filled.length > 0) {
              latest.current.applyRow?.(found.repeater.attribute, target.index, Object.fromEntries(filled));
            }
          });
        },
        () => {
          toast.error(__('Something went wrong. Please try again.'), {
            action: {
              label: __('Retry'),
              onClick: () => {
                lookup(moved, targets, rows, shapes);
              },
            },
          });
        },
      );
    }

    const timer = setTimeout(() => {
      const moved = [...waiting.current.moved];
      const targets = latest.current.fields
        .filter((field) => moved.some((attribute) => watches(field, attribute)))
        .map((field) => field.key)
        .slice(0, MAX_FIELDS);
      const asking = [...waiting.current.rows.values()].slice(0, MAX_FIELDS);
      const shapes = new Map(latest.current.fields.map((field) => [field.key, reshaped.current.get(field.attribute) ?? 0]));
      waiting.current = { moved: new Set(), rows: new Map() };
      lookup(moved, targets, asking, shapes);
    }, DEPENDENCY_DEBOUNCE);

    return () => {
      clearTimeout(timer);
    };
  }, [values, __]);

  return patches;
}
