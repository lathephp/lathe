import { useTranslation } from '@lathephp/core';
import { lazy, Suspense, useId, useRef, useState, type ReactNode } from 'react';
import { Badge } from '../components/ui/Badge';
import { Card } from '../components/ui/Card';
import { DetailField } from '../fields/registry';
import type { DetailFieldData, DetailRecord, LayoutBlock, RelationFieldSchema } from '../fields/types';
import { tabKeys, tabsList, tabsRoot, TabsTrigger } from '../components/ui/TabStrip';
import { cn } from '../lib/cn';
import { RecordLayout } from './RecordLayout';

// The panels load their table code only when a tab opens, as they did inside RecordLayout.
const RelationPanel = lazy(() => import('../relations/RelationPanel').then((module) => ({ default: module.RelationPanel })));
// A thread is a chunk of its own, so a record page without one never loads it.
const Thread = lazy(() => import('../relations/Thread').then((module) => ({ default: module.Thread })));
// The History card and its request wait until a record that keeps a log shows it.
const HistoryCard = lazy(() => import('./HistoryCard').then((module) => ({ default: module.HistoryCard })));

// The relation kinds drawn as a RelationPanel, the same list RecordLayout keeps.
const panelKinds = ['hasMany', 'morphMany', 'belongsToMany', 'morphToMany', 'morphedByMany', 'hasManyThrough', 'hasOneThrough'];

// The field components that point at one related record, each drawn as a card of its own.
const singularComponents = ['belongs-to-field', 'morph-to-field'];

// The query key a save under a via comes back with (Form.tsx), naming the relationship.
const tabQueryKey = 'tab';

type Parent = { uriKey: string; id: string | number };

/** One card of the right column: a belongsTo or morphTo field, or the block of a hasOne field. */
interface SingularCard {
  field: DetailFieldData;
  block: LayoutBlock | null;
}

interface Columns {
  tabs: RelationFieldSchema[];
  wide: DetailFieldData[];
  details: DetailFieldData[];
  /** The sections that fit the record, each a card of its own under its name. */
  cards: { name: string; fields: DetailFieldData[] }[];
  singular: SingularCard[];
}

/** The keys of the relation blocks anywhere in the layout, so no panel lists them in Details. */
function relationKeys(blocks: LayoutBlock[]): string[] {
  return blocks.flatMap((block) => {
    if (block.type === 'grid') {
      return relationKeys(block.items);
    }

    if (block.type === 'tab-group') {
      return block.tabs.flatMap((tab) => relationKeys(tab.items));
    }

    return block.type === 'panel' ? [] : [block.key];
  });
}

/**
 * Sorts the layout into the two columns, in layout order. Sections, grids and field tab groups
 * only order the fields here; the forms keep them.
 */
function columns(record: DetailRecord): Columns {
  const byKey = new Map(record.fields.map((field) => [field.key, field]));
  const left = new Set([record.header?.badge, record.header?.meta, record.titleKey, ...relationKeys(record.layout)]);
  const result: Columns = { tabs: [], wide: [], details: [], cards: [], singular: [] };

  function walk(blocks: LayoutBlock[]) {
    for (const block of blocks) {
      if (block.type === 'grid') {
        walk(block.items);
      } else if (block.type === 'tab-group') {
        block.tabs.forEach((tab) => {
          walk(tab.items);
        });
      } else if (block.type === 'panel') {
        const card = block.ownCard === true ? { name: block.name, fields: [] as DetailFieldData[] } : null;

        if (card !== null) {
          result.cards.push(card);
        }

        for (const key of block.fields) {
          const field = byKey.get(key);

          if (field === undefined || left.has(key)) {
            continue;
          }

          if (singularComponents.includes(field.component)) {
            result.singular.push({ field, block: null });
          } else if (field.stacked) {
            result.wide.push(field);
          } else {
            (card?.fields ?? result.details).push(field);
          }
        }
      } else if (block.type === 'relation-field') {
        const field = block.field as RelationFieldSchema;

        if (panelKinds.includes(field.kind)) {
          result.tabs.push(field);
        }
      } else {
        const field = byKey.get(block.key);

        if (field !== undefined) {
          result.singular.push({ field, block });
        }
      }
    }
  }

  walk(record.layout);

  return result;
}

/**
 * A detail page's body: the to-many relations as tabs and the wide fields in the main column,
 * then the Details card and one card per related record in the right one. Below 1024 px the
 * right column follows the main one.
 */
export function RecordColumns({ record, parent }: { record: DetailRecord; parent: Parent }) {
  const { __ } = useTranslation();
  const { tabs, wide, details, cards, singular } = columns(record);
  const [active, setActive] = useState(() => initialTab(tabs));
  // A tab mounts when it first opens, so its panel loads then.
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set([active]));
  const tabsRef = useRef<HTMLDivElement>(null);

  function select(index: number) {
    setActive(index);
    setOpened(new Set(opened).add(index));
    const url = new URL(window.location.href);
    url.searchParams.set(tabQueryKey, tabs[index]?.key ?? '');
    window.history.replaceState(window.history.state, '', url);
  }

  // The full log is the Action Events panel the server adds to a record that keeps one.
  const log = tabs.findIndex((field) => field.relationship === 'actions');
  const detailsCard = details.length === 0 ? null : <FieldList label={__('Details')} fields={details} />;
  const ownCards = cards.filter((card) => card.fields.length > 0).map((card) => <FieldList key={card.name} label={card.name} fields={card.fields} />);
  // With nothing else to show, the Details card takes the main column.
  const mainHolds = tabs.length > 0 || wide.length > 0;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div data-detail-column="main" className="min-w-0 space-y-6 lg:col-span-2">
        {tabs.length > 0 ? (
          <div ref={tabsRef}>
            <RelationTabs parent={parent} tabs={tabs} counts={record.counts ?? {}} active={active} opened={opened} onSelect={select} />
          </div>
        ) : null}
        {wide.map((field) => (
          <FieldCard key={field.key} label={field.label}>
            <div className="min-w-0 break-words px-5 py-4 text-sm">
              <DetailField field={field} />
            </div>
          </FieldCard>
        ))}
        {mainHolds ? null : detailsCard}
      </div>
      <div data-detail-column="side" className="min-w-0 space-y-6">
        {mainHolds ? detailsCard : null}
        {ownCards}
        {singular.map((card) =>
          card.block !== null ? (
            // RecordLayout draws a hasOne block as SingularRelationPanel, which then stays in the chunk forms share.
            <RecordLayout key={card.field.key} blocks={[card.block]} detailFields={new Map([[card.field.key, card.field]])} renderField={() => null} />
          ) : (
            <FieldCard key={card.field.key} label={card.field.label}>
              <div className="min-w-0 break-words px-5 py-4 text-sm">
                <DetailField field={card.field} />
              </div>
            </FieldCard>
          ),
        )}
        {record.history === true ? (
          <Suspense fallback={null}>
            <HistoryCard
              uriKey={parent.uriKey}
              id={parent.id}
              onShowAll={() => {
                if (log >= 0) {
                  select(log);
                  tabsRef.current?.scrollIntoView({ block: 'start' });
                }
              }}
            />
          </Suspense>
        ) : null}
      </div>
    </div>
  );
}

/** A card of the record page: its heading in a header row over a bottom border, then its body. */
/** A card of labelled field values, as Details lists them. */
function FieldList({ label, fields }: { label: string; fields: DetailFieldData[] }) {
  return (
    <FieldCard label={label}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 px-5 py-4 text-[13px] leading-[18px]">
        {fields.map((field) => (
          <div key={field.key} className="contents">
            <dt className="text-muted-foreground">{field.label}</dt>
            <dd className={cn('min-w-0 break-words', field.textAlign === 'right' && 'text-end', field.textAlign === 'center' && 'text-center')}>
              <DetailField field={field} />
            </dd>
          </div>
        ))}
      </dl>
    </FieldCard>
  );
}

function FieldCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Card role="region" aria-label={label} className="gap-0 overflow-visible py-0 text-base">
      <header className="border-b border-border px-5 py-3.5">
        <h2 className="text-base font-semibold">{label}</h2>
      </header>
      {children}
    </Card>
  );
}

/** The tab the URL names by relation, else the first. A save under a via comes back that way. */
function initialTab(tabs: RelationFieldSchema[]): number {
  const named = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(tabQueryKey);
  const index = tabs.findIndex((field) => field.key === named || field.relationship === named);

  return Math.max(index, 0);
}

/**
 * The main card: a row of line tabs with their counts, the open panel's buttons at its end, then
 * the open panel's table.
 */
function RelationTabs({ parent, tabs, counts, active, opened, onSelect }: { parent: Parent; tabs: RelationFieldSchema[]; counts: Record<string, number>; active: number; opened: ReadonlySet<number>; onSelect: (index: number) => void }) {
  const id = useId();
  // The open panel draws its Create or Attach button into this end of the tab row.
  const [actions, setActions] = useState<HTMLDivElement | null>(null);
  // Counts the open panels loaded since the page did, over the page's own.
  const [loaded, setLoaded] = useState<Record<string, number>>({});
  const keys = tabKeys(onSelect, false);

  return (
    <Card className="gap-0 overflow-hidden py-0 text-base">
      <div data-orientation="horizontal" className={cn(tabsRoot, 'flex items-center border-b border-border px-4 pt-2.5 pb-2')}>
        <div role="tablist" data-variant="line" aria-orientation="horizontal" className={cn(tabsList, 'h-auto min-w-0 flex-wrap gap-y-2')}>
          {tabs.map((field, index) => {
            const count = field.withCount ? (loaded[field.key] ?? counts[field.key]) : undefined;

            return (
              <TabsTrigger
                key={field.key}
                id={`${id}-tab-${field.key}`}
                active={index === active}
                aria-controls={`${id}-panel-${field.key}`}
                onKeyDown={keys}
                onClick={() => {
                  onSelect(index);
                }}
              >
                {field.label}
                {count === undefined ? null : (
                  <>
                    {' '}
                    <Badge variant="secondary" className="tabular-nums">
                      {String(count)}
                    </Badge>
                  </>
                )}
              </TabsTrigger>
            );
          })}
        </div>
        <div ref={setActions} className="ms-auto flex shrink-0 items-center gap-2 empty:hidden" />
      </div>
      {tabs.map((field, index) => (
        <div key={field.key} id={`${id}-panel-${field.key}`} role="tabpanel" aria-labelledby={`${id}-tab-${field.key}`} hidden={index !== active}>
          {opened.has(index) ? (
            <Suspense fallback={null}>
              {/* A tab shows its panel open; collapsed() folds it only outside a tab. */}
              {field.thread != null ? (
                // The tab's card draws no inset of its own; a table runs edge to edge, a thread does not.
                <div className="px-5 py-4">
                  <Thread parent={parent} field={field} />
                </div>
              ) : (
                <RelationPanel
                  parent={parent}
                  field={{ ...field, collapsed: false }}
                  tab={{
                    actions: index === active ? actions : null,
                    onCount: (count) => {
                      setLoaded((current) => (current[field.key] === count ? current : { ...current, [field.key]: count }));
                    },
                  }}
                />
              )}
            </Suspense>
          ) : null}
        </div>
      ))}
    </Card>
  );
}
