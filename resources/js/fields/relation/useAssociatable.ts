import { __panel, ApiError, request, toast, useLathe, useTranslation } from '@lathephp/core';
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { FieldSchema } from '../types';

/** One record a relation picker offers. */
export interface AssociatableItem {
  value: string | number;
  display: string;
  subtitle?: string;
}

interface AssociatablePage {
  items: AssociatableItem[];
  has_more: boolean;
}

/** A record named by its Resource and key. */
export interface LookupRecord {
  uriKey: string;
  id: string | number;
}

interface Options {
  /** Requests go out only while the control is open. */
  open: boolean;
  term: string;
  withTrashed: boolean;
  /** The chosen type's uriKey, which a morphTo lookup needs. */
  type?: string;
  /** The record to look up for when the page is not its edit form, such as an index row. */
  record?: LookupRecord;
  /** The lookup URL when the page is no record form, such as a panel's attach modal. */
  endpoint?: string;
  /** The form's values, of which the field sends the attributes it lists in dependsOn. */
  values?: Record<string, unknown>;
}

/** The scalar a form value sends to the server: a picked record sends its key, empty and nested values nothing. */
function sent(value: unknown): string | null {
  const scalar = typeof value === 'object' && value !== null && 'value' in value ? value.value : value;

  return typeof scalar === 'string' || typeof scalar === 'number' || typeof scalar === 'boolean' ? String(scalar) : null;
}

/** The form values a relation field follows, as `values[attribute]=value` pairs in the order of its dependsOn. */
function followed(field: FieldSchema, values: Record<string, unknown> | undefined): [string, string][] {
  const attributes = Array.isArray(field.dependsOn) ? (field.dependsOn as string[]) : [];

  return attributes.flatMap((attribute) => {
    const value = sent(values?.[attribute]);

    return value === null ? [] : [[`values[${attribute}]`, value] as [string, string]];
  });
}

/** The lookup URL of each relation field in a form that belongs to no Resource, such as an action modal. */
export const AssociatableEndpoint = createContext<((attribute: string) => string) | null>(null);

/**
 * Where a relation field's options come from: the form's own lookup when it gives one, else the
 * edit form's route when the page is an edit form or names a record, the create form's route otherwise.
 */
export function useAssociatableEndpoint(field: FieldSchema, record?: LookupRecord): string {
  const { apiPath } = useLathe();
  const shared = useSyncExternalStore(__panel.sharedProps.subscribe, __panel.sharedProps.get);
  const scoped = useContext(AssociatableEndpoint);
  const uriKey = record?.uriKey ?? (shared.resource as { uriKey?: string } | undefined)?.uriKey ?? '';
  const attribute = typeof field.relationship === 'string' ? field.relationship : field.attribute;
  const id = record?.id ?? (shared.mode === 'update' ? String(shared.id) : undefined);

  if (scoped !== null) {
    return scoped(attribute);
  }

  return id !== undefined ? `${apiPath}/resources/${uriKey}/${String(id)}/${attribute}/associatable` : `${apiPath}/resources/${uriKey}/associatable/${attribute}`;
}

/**
 * The options of a relation field, one server page at a time. Opening asks at once, a typed
 * term waits the field's debounce (500 ms by default). A failure clears the options: a refused
 * term (422) returns the server's message, a refusal (403) says the user may not list the records,
 * and any other failure toasts with Retry.
 */
export function useAssociatable(field: FieldSchema, { open, term, withTrashed, type, record, endpoint: given, values }: Options) {
  const { __ } = useTranslation();
  const [query, setQuery] = useState(term.trim());
  const following = new URLSearchParams(followed(field, values)).toString();
  // A new term, With Trashed or a followed value starts again at page 1.
  const key = `${query}|${String(withTrashed)}|${following}`;
  const [paging, setPaging] = useState({ key, page: 1 });
  const page = paging.key === key ? paging.page : 1;
  const [attempt, setAttempt] = useState(0);
  // The followed values the result was asked with: options of an older value are not offered.
  const [result, setResult] = useState<{ items: AssociatableItem[]; hasMore: boolean; loaded: boolean; error: string | null; following: string }>({
    items: [],
    hasMore: false,
    loaded: false,
    error: null,
    following,
  });
  const debounce = typeof field.debounce === 'number' ? field.debounce : 500;

  const derived = useAssociatableEndpoint(field, record);
  const endpoint = given ?? derived;

  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(term.trim());
    }, debounce);

    return () => {
      clearTimeout(timer);
    };
  }, [term, debounce]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({ ...(type === undefined ? {} : { type }), q: query, page: String(page) });

    if (withTrashed) {
      params.set('with_trashed', '1');
    }

    new URLSearchParams(following).forEach((value, name) => {
      params.set(name, value);
    });

    request<AssociatablePage>(`${endpoint}${endpoint.includes('?') ? '&' : '?'}${params.toString()}`, { signal: controller.signal, toastOnError: false }).then(
      (reply) => {
        const items = reply?.items ?? [];
        setResult((current) => ({ items: page === 1 ? items : [...current.items, ...items], hasMore: reply?.has_more === true, loaded: true, error: null, following }));
      },
      (error: unknown) => {
        // Typing on or closing aborts the request it replaces; only a real failure counts.
        if (controller.signal.aborted) {
          return;
        }

        // Options from an earlier term must not stay pickable under the new one.
        // A user who may not list the related records gets a plain answer; a retry cannot help.
        const message =
          error instanceof ApiError && error.status === 403
            ? __('You may not list these records.')
            : error instanceof ApiError && error.status === 422
              ? (error.data as { message?: unknown } | null)?.message
              : undefined;
        setResult({ items: [], hasMore: false, loaded: false, error: typeof message === 'string' ? message : null, following });

        if (typeof message !== 'string') {
          toast.error(__('Something went wrong. Please try again.'), {
            action: {
              label: __('Retry'),
              onClick: () => {
                setAttempt((count) => count + 1);
              },
            },
          });
        }
      },
    );

    return () => {
      controller.abort();
    };
  }, [open, endpoint, type, query, page, withTrashed, following, attempt, __]);

  return {
    ...(result.following === following ? result : { items: [], hasMore: false, loaded: false, error: null }),
    more: () => {
      setPaging({ key, page: page + 1 });
    },
  };
}
