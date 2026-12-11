import { request, useLathe, useQuery } from '@lathephp/core';
import { Avatar, AvatarFallback, AvatarImage } from '@lathephp/ui';
import { createPortal } from 'react-dom';
import { DetailField } from '../registry';
import type { DetailFieldData } from '../types';

interface PeekPayload {
  id: string | number;
  title: string;
  subtitle: string;
  avatar: { url?: string | null; initials?: string } | null;
  fields: DetailFieldData[];
}

/** The card a peek request fills. Each record's payload stays in the query cache, so a second hover sends nothing. */
export function PeekCard({ uriKey, id, top, left }: { uriKey: string; id: string | number; top: number; left: number }) {
  const { apiPath } = useLathe();
  const { data } = useQuery({
    queryKey: ['relation-peek', uriKey, id],
    queryFn: ({ signal }) => request<PeekPayload>(`${apiPath}/resources/${uriKey}/${String(id)}/peek`, { signal }),
    staleTime: Infinity,
  });

  if (data === undefined || data === null) {
    return null;
  }

  // The card goes to document.body, fixed, because a table cell's overflow would clip it. A hover
  // preview with links, so the style draws it as a popover, not a tooltip.
  return createPortal(
    <div data-lathe-peek style={{ position: 'fixed', top: `${String(top)}px`, left: `${String(left)}px` }} className="cn-popover-content w-72 max-w-[calc(100vw-1rem)]">
      <div className="flex items-center gap-2">
        <Avatar>
          {typeof data.avatar?.url === 'string' ? <AvatarImage src={data.avatar.url} alt="" /> : null}
          <AvatarFallback>{data.avatar?.initials ?? ''}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="truncate font-medium">{data.title}</p>
          {data.subtitle !== '' && <p className="text-muted-foreground truncate text-sm">{data.subtitle}</p>}
        </div>
      </div>
      {data.fields.length > 0 && (
        <dl className="space-y-1 text-sm">
          {data.fields.map((field) => (
            <div key={field.key} className="flex gap-2">
              <dt className="text-muted-foreground shrink-0">{field.label}</dt>
              <dd className="min-w-0 truncate">
                <DetailField field={field} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>,
    document.body,
  );
}
