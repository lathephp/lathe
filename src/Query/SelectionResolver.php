<?php

namespace Lathe\Query;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Support\LazyCollection;
use Illuminate\Validation\ValidationException;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Lenses\Lens;
use Lathe\Resources\Resource;

/**
 * The rows a Selection names. It reads them only through ResourceQuery, so scopes, hooks,
 * search, filters, tabs and lenses narrow a selection exactly as they narrow the index.
 */
class SelectionResolver
{
    /** @var Builder<Model>|null */
    protected ?Builder $query = null;

    protected ?PivotVia $via = null;

    protected bool $viaResolved = false;

    public function __construct(
        protected Resource $resource,
        protected LatheRequest $request,
        protected Selection $selection,
        protected ?Lens $lens = null,
    ) {
        //
    }

    /**
     * The scoped query narrowed to the selection: the named keys in mode ids, everything
     * the index state shows but the exclusions in mode all.
     *
     * @return Builder<Model>
     */
    public function query(): Builder
    {
        if ($this->query === null) {
            $index = $this->indexQuery();
            $rowKey = $index->groupedRowKey();
            $this->query = $rowKey === null ? $this->narrow($index->scoped()) : $this->narrowGroups($index->scoped(), $rowKey);
        }

        return clone $this->query;
    }

    /**
     * The query() rows in the selection's sort, then the key. Only an export reads it: bulk
     * actions page by id, so query() stays unsorted. 422 on `sort` for a sort the index refuses.
     *
     * @return Builder<Model>
     */
    public function sortedQuery(): Builder
    {
        return $this->narrow($this->indexQuery(sorted: true)->sorted());
    }

    /**
     * The lens the selection reads through when its query uses GROUP BY (Lens::rowKey() names
     * a column), else null. Its rows are groups keyed by that column, not records.
     */
    public function groupedLens(): ?Lens
    {
        $lens = $this->pivotVia() === null ? ($this->lens ?? $this->selectionLens()) : null;

        return $lens !== null && $lens::rowKey() !== null ? $lens : null;
    }

    /**
     * 422 on `selection` when no row matches.
     */
    public function ensureNotEmpty(): void
    {
        if (! $this->query()->exists()) {
            throw ValidationException::withMessages(['selection' => Lathe::__('Select at least one row.')]);
        }
    }

    /**
     * Whether more than $max rows match, read through a subquery that stops one row past
     * it. Mode ids answers from the length of its list.
     */
    public function exceeds(int $max): bool
    {
        if (! $this->selection->isAll()) {
            return count($this->selection->ids) > $max;
        }

        $query = $this->query();
        $capped = $query->toBase()->select($this->keyColumn())->limit($max + 1);

        return $capped->newQuery()->fromSub($capped, 'capped')->count() > $max;
    }

    /**
     * The one record the selection names, by its id or as the only row a select-all matches;
     * null for several rows or a grouped lens, whose row is a group, not a record.
     */
    public function soleRecord(): ?Model
    {
        if ($this->groupedLens() !== null || $this->exceeds(1)) {
            return null;
        }

        $record = $this->lazy(1)->first();

        return $record instanceof Model ? $record : null;
    }

    /**
     * The rows in chunks of $chunk by key, or by a grouped lens's row key, so a set of any size
     * is never loaded whole.
     *
     * @return LazyCollection<int, Model>
     */
    public function lazy(int $chunk = 200): LazyCollection
    {
        $query = $this->query();
        $rowKey = $this->groupedLens()?->rowKey();

        return $query->lazyById($chunk, $this->keyColumn(), $rowKey ?? $query->getModel()->getKeyName());
    }

    /**
     * The qualified column that names one row: the grouped lens's row key, else the primary key.
     */
    protected function keyColumn(): string
    {
        $model = $this->query()->getModel();
        $rowKey = $this->groupedLens()?->rowKey();

        return $rowKey === null ? $model->getQualifiedKeyName() : $model->qualifyColumn($rowKey);
    }

    /**
     * The index read of the selection's state, built from a copy of the request that holds
     * only that state, so the URL of the action never narrows it. Only a sorted read carries
     * the sort: a lens's query() may order itself through withOrdering(), and the id paging of
     * bulk actions would then skip and repeat rows.
     */
    protected function indexQuery(bool $sorted = false): ResourceQuery
    {
        $state = array_filter([
            'q' => $this->selection->q,
            'filter' => $this->selection->filters,
            'tab' => $this->selection->tab,
            'saved_tab' => $this->selection->savedTab,
            'trashed' => $this->selection->trashed,
            'sort' => $sorted ? $this->selection->sort : null,
        ], fn (mixed $value) => $value !== null && $value !== '' && $value !== []);

        $query = new ResourceQuery($this->resource, $this->request->duplicate($state), QueryContext::Index);
        $via = $this->pivotVia();

        // A fresh relation off the parent, so reading through it never changes the via's own.
        $relation = $via === null ? null : $via->parent->{$via->field->attribute()}();

        if ($via !== null && $relation instanceof Relation) {
            return $query->forRelation($relation, $via->field);
        }

        $lens = $this->lens ?? $this->selectionLens();

        return $lens === null ? $query : $query->forLens($lens);
    }

    /**
     * The parent pivot relation the selection's via names, or null without one; 422 for a via
     * the user may not follow.
     */
    public function pivotVia(): ?PivotVia
    {
        if (! $this->viaResolved) {
            $via = $this->selection->via;
            $this->via = $via === null || $via === '' ? null : PivotVia::resolve($this->request, $this->resource::class, $via);
            $this->viaResolved = true;
        }

        return $this->via;
    }

    /**
     * The lens the selection names: 404 when the Resource has none by that key, 403 when
     * canSee or the viewLens ability refuses it.
     */
    protected function selectionLens(): ?Lens
    {
        $key = $this->selection->lens;

        if ($key === null || $key === '') {
            return null;
        }

        $lens = collect($this->resource->lenses($this->request))->first(fn (Lens $lens) => $lens->uriKey() === $key);

        abort_if($lens === null, 404);
        abort_unless($lens->authorizedToSee($this->request), 403);
        abort_unless(app(ResourceAuthorization::class)->allowsLens($this->request->user(), $this->resource::class, $lens), 403);

        return $lens;
    }

    /**
     * @param  Builder<Model>  $query
     * @return Builder<Model>
     */
    protected function narrow(Builder $query): Builder
    {
        return $this->selection->isAll()
            ? $query->whereKeyNot($this->selection->exclusions)
            : $query->whereKey($this->selection->ids);
    }

    /**
     * The grouped rows read through a query over the lens's own, under the model's table name,
     * so the row key is a plain column even where it is an alias the grouped WHERE cannot see.
     * Scopes, search and filters already ran inside the lens's query.
     *
     * @param  Builder<Model>  $grouped
     * @return Builder<Model>
     */
    protected function narrowGroups(Builder $grouped, string $rowKey): Builder
    {
        $model = $grouped->getModel();
        // A model query with no $with or $withCount: they read record columns a group lacks.
        $query = $model->newModelQuery()->fromSub($grouped, $model->getTable());
        $column = $model->qualifyColumn($rowKey);

        return $this->selection->isAll()
            ? $query->whereNotIn($column, $this->selection->exclusions)
            : $query->whereIn($column, $this->selection->ids);
    }
}
