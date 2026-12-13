import { formatDateTime, QueryClientProvider, queryClient, request, useLathe, useQuery, useTranslation } from '@lathephp/core';
import { Avatar, AvatarFallback, AvatarImage } from '@lathephp/ui';
import { useState } from 'react';
import { Button } from '../components/ui/Button';
import { DetailField } from '../fields/registry';
import type { DetailFieldData, RelationFieldSchema } from '../fields/types';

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
 * its author, its time and its fields, and Show earlier for the entries before them.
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
  // The pages Show earlier loaded, oldest first, and whether more wait before them.
  const [earlier, setEarlier] = useState<{ entries: ThreadEntry[]; hasEarlier: boolean } | null>(null);
  const [loading, setLoading] = useState(false);

  if (latest.data == null) {
    return null;
  }

  const entries = [...(earlier?.entries ?? []), ...latest.data.entries];
  const hasEarlier = earlier?.hasEarlier ?? latest.data.hasEarlier;

  async function showEarlier() {
    const first = entries[0];

    if (first === undefined) {
      return;
    }

    setLoading(true);

    try {
      const page = await request<ThreadPage>(`${url}?before=${encodeURIComponent(String(first.id))}`);
      setEarlier({ entries: [...(page?.entries ?? []), ...(earlier?.entries ?? [])], hasEarlier: page?.hasEarlier ?? false });
    } finally {
      setLoading(false);
    }
  }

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
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
