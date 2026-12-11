import { Deferred } from '@inertiajs/react';
import { useTranslation } from '@lathephp/core';
import { Suspense } from 'react';
import { Select } from '../components/ui/Select';
import { countText } from './countText';
import { Pagination } from './lazy';
import type { IndexProps } from './types';
import type { IndexUrlState } from './useIndexState';

interface IndexFooterProps extends Pick<IndexProps, 'resource' | 'state' | 'count'> {
  /** The rows on screen, those load-more appended included. */
  rowCount: number;
  /** The last page load-more appended, or the current page before any load. */
  loadedPage: number;
  hasMorePages: boolean;
  loadingMore: boolean;
  visit: (changes: IndexUrlState) => void;
  onLoadMore: () => void;
}

// Load-more stops here and a pager takes over, so the page never holds more rows.
const MAX_ROWS = 100;

export function IndexFooter({ resource, state, count, rowCount, loadedPage, hasMorePages, loadingMore, visit, onLoadMore }: IndexFooterProps) {
  const { __ } = useTranslation();
  const capped = resource.definition.paginationType === 'load-more' && rowCount >= MAX_ROWS && hasMorePages;
  const from = state.perPage === 'all' ? 1 : (state.page - 1) * state.perPage + 1;
  const to = from + rowCount - 1;
  // The server shows All only up to the count cap, so the select offers it once the count is known within the cap.
  // An exact count is never capped, so its value is held against the cap too.
  const cap = resource.definition.countCap;
  const sizes = resource.perPageOptions.filter(
    (option) => option !== 'all' || state.perPage === 'all' || (count != null && !count.capped && cap !== undefined && count.value <= cap),
  );

  return (
    // The pager first, then the page size and the range at the end. All has one page, so no pager.
    <div className="lathe-footer">
      {state.perPage !== 'all' && (
        <Suspense fallback={null}>
          <Pagination
            type={capped ? 'simple' : resource.definition.paginationType}
            page={capped ? loadedPage : state.page}
            perPage={state.perPage}
            count={count}
            hasMorePages={hasMorePages}
            loadingMore={loadingMore}
            onPage={(page) => {
              visit({ page });
            }}
            onLoadMore={onLoadMore}
          />
        </Suspense>
      )}
      <div className="ms-auto flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <label htmlFor="per-page">{__('Per page')}</label>
          <Select
            id="per-page"
            size="sm"
            value={String(state.perPage)}
            options={sizes.map((option) => ({ value: String(option), label: option === 'all' ? __('All') : String(option) }))}
            onChange={(option) => {
              visit({ per_page: option === 'all' ? 'all' : Number(option) });
            }}
          />
        </div>
        <p className="tabular-nums">
          {/* Simple pagination counts nothing, so it shows the range alone. */}
          {resource.definition.paginationType === 'simple' ? (
            __(':from–:to', { from, to })
          ) : (
            <Deferred
              data="count"
              fallback={__(':from–:to', { from, to })}
              // A failed count keeps the rows and shows an em dash for the total.
              rescue={__(':from–:to of :count', { from, to, count: '—' })}
            >
              {count === null || count === undefined ? __(':from–:to', { from, to }) : __(':from–:to of :count', { from, to, count: countText(count) })}
            </Deferred>
          )}
        </p>
      </div>
    </div>
  );
}
