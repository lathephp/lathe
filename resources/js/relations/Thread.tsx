import { formatDateTime, QueryClientProvider, queryClient, request, toast, useLathe, useQuery, useTranslation } from '@lathephp/core';
import { Avatar, AvatarFallback, AvatarImage } from '@lathephp/ui';
import { useEffect, useId, useState } from 'react';
import { Modal, ModalFooter, ModalHeader, ModalTitle } from '../components/Modal';
import { Button } from '../components/ui/Button';
import { DetailField } from '../fields/registry';
import type { DetailFieldData, FormPayload, RelationFieldSchema } from '../fields/types';
import { FormFields } from '../records/FormFields';
import { useRecordForm } from '../records/useRecordForm';
import { useRelateFlags } from './useRelationIndex';

/** One entry of a thread: a record of the panel's relation, with who wrote it and when. */
export interface ThreadEntry {
  id: number | string;
  author: { name: string; avatar: { url: string | null; initials: string | null } } | null;
  createdAt: string | null;
  createdAtHuman: string | null;
  /** The related Resource's own detail fields, the body of the entry. */
  fields: DetailFieldData[];
  abilities: { delete: boolean };
}

/** The reply of GET resources/{resource}/{id}/{relationship} for a thread. */
export interface ThreadPage {
  entries: ThreadEntry[];
  hasEarlier: boolean;
}

interface ThreadProps {
  parent: { uriKey: string; id: string | number };
  field: RelationFieldSchema;
}

/**
 * A hasMany or morphMany panel drawn as a conversation: its newest entries oldest first, each with
 * its author, its time and its fields, Show earlier for the entries before them, and the related
 * Resource's create form under them as the composer.
 */
export function Thread({ parent, field }: ThreadProps) {
  return (
    // The thread reads through the shared client even where no provider wraps the page.
    <QueryClientProvider client={queryClient}>
      <ThreadBody parent={parent} field={field} />
    </QueryClientProvider>
  );
}

function ThreadBody({ parent, field }: ThreadProps) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const url = `${apiPath}/resources/${parent.uriKey}/${String(parent.id)}/${field.relationship}`;
  const latest = useQuery({ queryKey: ['thread', url], queryFn: () => request<ThreadPage>(url), staleTime: 0 });
  // Every entry shown so far beyond the newest page, so a send or a delete that moves the page keeps
  // them; whether entries wait before the oldest, once Show earlier has said; and the ones deleted.
  const [known, setKnown] = useState<ThreadEntry[]>([]);
  const [earlierLeft, setEarlierLeft] = useState<boolean | null>(null);
  const [deleted, setDeleted] = useState<ReadonlySet<ThreadEntry['id']>>(new Set());
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState<ThreadEntry | null>(null);
  const deleteTitleId = useId();
  const flags = useRelateFlags(parent.uriKey, parent.id);
  const canAdd = flags.data?.[field.relationship]?.add === true;

  if (latest.data == null) {
    return null;
  }

  const entries = merged([...known, ...latest.data.entries]).filter((entry) => !deleted.has(entry.id));
  const hasEarlier = earlierLeft ?? latest.data.hasEarlier;

  async function showEarlier() {
    const first = entries[0];

    if (first === undefined) {
      return;
    }

    setLoading(true);

    try {
      const page = await request<ThreadPage>(`${url}?before=${encodeURIComponent(String(first.id))}`);
      setKnown([...(page?.entries ?? []), ...entries]);
      setEarlierLeft(page?.hasEarlier ?? false);
    } finally {
      setLoading(false);
    }
  }

  async function remove(target: ThreadEntry) {
    setDeleting(null);

    try {
      await request(`${apiPath}/resources/${field.resource}/${String(target.id)}`, { method: 'DELETE' });
    } catch {
      return;
    }

    setDeleted((current) => new Set(current).add(target.id));
  }

  const singular = field.singularLabel.toLocaleLowerCase();

  return (
    <section aria-label={field.label} data-lathe-thread="" className="space-y-4">
      {hasEarlier ? (
        <Button variant="outline" size="sm" disabled={loading} onClick={() => void showEarlier()}>
          {__('Show earlier')}
        </Button>
      ) : null}
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{__('No :resource yet', { resource: field.label.toLocaleLowerCase() })}</p>
      ) : (
        <ol className="space-y-4">
          {entries.map((entry) => (
            <li key={String(entry.id)} data-lathe-thread-entry="" className="flex gap-3">
              <Avatar>
                {entry.author?.avatar.url != null ? <AvatarImage src={entry.author.avatar.url} alt="" /> : null}
                <AvatarFallback>{entry.author?.avatar.initials ?? ''}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  {entry.author === null ? null : <span className="font-medium">{entry.author.name}</span>}
                  {entry.createdAt === null ? null : (
                    <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)} className="text-xs text-muted-foreground">
                      {entry.createdAtHuman}
                    </time>
                  )}
                </p>
                {entry.fields.map((body) => (
                  <div key={body.key} className="text-sm break-words whitespace-pre-line">
                    <DetailField field={body} />
                  </div>
                ))}
              </div>
              {entry.abilities.delete ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="shrink-0 self-start text-muted-foreground"
                  onClick={() => {
                    setDeleting(entry);
                  }}
                >
                  {__('Delete')}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {canAdd ? (
        <Composer
          parent={parent}
          field={field}
          onSent={() => {
            // The newest page moves on by one; the entries shown before it stay.
            setKnown(entries);
            void latest.refetch();
          }}
        />
      ) : null}
      {deleting === null ? null : (
        <Modal
          labelledBy={deleteTitleId}
          onClose={() => {
            setDeleting(null);
          }}
        >
          <ModalHeader>
            <ModalTitle id={deleteTitleId}>{__('Delete :title?', { title: singular })}</ModalTitle>
          </ModalHeader>
          <ModalFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDeleting(null);
              }}
            >
              {__('Cancel')}
            </Button>
            <Button
              variant="destructive-solid"
              onClick={() => {
                void remove(deleting);
              }}
            >
              {__('Delete')}
            </Button>
          </ModalFooter>
        </Modal>
      )}
    </section>
  );
}

/** The entries once each, in the thread's order: by time, then by key. */
function merged(entries: ThreadEntry[]): ThreadEntry[] {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const time = (entry: ThreadEntry) => (entry.createdAt === null ? 0 : Date.parse(entry.createdAt));

  return [...byId.values()].sort((a, b) => time(a) - time(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Whether a form value holds nothing a person typed. */
function blank(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);
}

/**
 * The related Resource's create form under the thread, created through the parent's via. The
 * parent's field comes locked and the author is the signed-in user, so neither is drawn.
 */
function Composer({ parent, field, onSent }: ThreadProps & { onSent: () => void }) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const via = `${parent.uriKey}/${String(parent.id)}/${field.relationship}`;
  const [form, setForm] = useState<FormPayload | null>(null);
  // A new round after each send draws the form afresh, empty.
  const [round, setRound] = useState(0);

  useEffect(() => {
    const abort = new AbortController();

    request<FormPayload>(`${apiPath}/resources/${field.resource}/creation-fields?via=${encodeURIComponent(via)}`, { signal: abort.signal, toastOnError: false }).then(
      (payload) => {
        setForm(payload === null ? null : { ...payload, fields: payload.fields.filter((item) => item.readonly !== true && item.attribute !== field.thread?.author) });
      },
      () => {
        if (!abort.signal.aborted) {
          toast.error(__('Something went wrong. Please try again.'));
        }
      },
    );

    return () => {
      abort.abort();
    };
    // The form loads once per thread.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [via]);

  return form === null ? null : (
    <ComposerForm
      key={round}
      field={field}
      via={via}
      form={form}
      onSent={() => {
        setRound((current) => current + 1);
        onSent();
      }}
    />
  );
}

function ComposerForm({ field, via, form, onSent }: { field: RelationFieldSchema; via: string; form: FormPayload; onSent: () => void }) {
  const { __ } = useTranslation();
  const record = useRecordForm(
    { resource: { uriKey: field.resource, label: field.singularLabel, singularLabel: field.singularLabel, abilities: { create: true } }, mode: 'create', id: null, form, via, drafts: false, invalidToast: false },
    () => {
      onSent();
    },
  );
  const empty = form.fields.every((item) => blank(record.values[item.attribute]));

  return (
    <form
      noValidate
      data-lathe-form=""
      className="space-y-3 border-t border-border pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        // The composer sits inside the record page in the React tree, and a submit bubbles up it.
        event.stopPropagation();
        void record.submit();
      }}
    >
      <FormFields uriKey={field.resource} mode="create" id={null} record={record} idPrefix={`thread-${field.key}`} bare />
      <div className="flex justify-end">
        <Button type="submit" disabled={empty || record.busy || record.uploading}>
          {record.uploading ? __('Uploading…') : __('Send')}
        </Button>
      </div>
    </form>
  );
}
