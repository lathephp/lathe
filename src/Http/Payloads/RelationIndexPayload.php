<?php

namespace Lathe\Http\Payloads;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\Relation;
use Lathe\Actions\Action;
use Lathe\Actions\ActionMenu;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Field\Contracts\PrimesForPage;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Field\FieldResolver;
use Lathe\Field\Relations\BelongsToManyField;
use Lathe\Field\Relations\RelationField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;
use Lathe\Resources\TrafficCop;

/**
 * One page of a relation panel: the related Resource's rows read through the parent's relation.
 */
class RelationIndexPayload
{
    public function __construct(
        protected LatheRequest $request,
        protected ResourceAuthorization $authorization,
        protected IndexPayload $index,
    ) {
        //
    }

    /**
     * Each row is an index row plus `related_id`, and `pivot_id` for a pivot relation whose table
     * has an id column; the count is capped.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class  The related Resource.
     * @param  Relation<Model, Model, mixed>  $relation
     * @return array{columns: list<Field|array<string, mixed>>, sortKeys: list<string>, rows: list<array<string, mixed>>, count: array{value: int, exact: bool, capped: bool, estimated: bool}|null, page: int, perPage: int, perPageOptions: non-empty-list<int>, hasMore: bool, searchable: bool, pivotActions: list<array<string, mixed>>}
     */
    public function build(string $class, Model $parent, RelationField $field, Relation $relation): array
    {
        $resource = $class::make();
        $query = (new ResourceQuery($resource, $this->request))->forRelation($relation, $field);
        $rows = $query->rows();
        [$perPage, $page] = $query->page();
        $rowKey = $class::rowKey();
        $columns = array_values(array_filter(
            $this->index->columns($resource),
            fn (Field $column) => ! $column->isHiddenByDefault()
                && ! ($column instanceof RelationField && $column->pointsBackAt($parent, $field->attribute()))
                && ! $this->readsParent($column, $class, $parent),
        ));
        $pivotFields = array_values((new FieldCollection($query->pivotFields()))->forContext(FieldContext::Index, $this->request)->authorized($this->request)->all());

        foreach ($columns as $column) {
            if ($column instanceof PrimesForPage) {
                $column->primeForPage($rows);
            }
        }

        $softDeletes = $resource->definition()->usesSoftDeletes();
        $inline = $this->index->hasInlineColumn($columns);
        $tokens = $resource->definition()->usesTrafficCop() && $inline;
        $abilities = $this->authorization->abilitiesFor(
            $this->request->user(),
            $class,
            $rows,
            $this->index->rowAbilities($softDeletes, $inline),
        );

        return [
            // A pivot column says so: its inline cell saves through the pivot route, not the related record.
            'columns' => [...$columns, ...array_map(fn (Field $pivot) => [...$pivot->jsonSerialize(), 'pivot' => true], $pivotFields)],
            'sortKeys' => $query->sortKeys(),
            'rows' => array_values($rows->map(fn (Model $model) => [
                'id' => $model->getAttribute($rowKey),
                'title' => $resource->forModel($model)->title(),
                'cells' => [...FieldResolver::cells($model, $columns), ...$this->pivotCells($relation, $model, $pivotFields)],
                'abilities' => $abilities[$this->index->key($model)] ?? [],
                'related_id' => $model->getKey(),
                ...($tokens ? ['updatedAt' => TrafficCop::token($model)] : []),
                ...($relation instanceof BelongsToMany && $model->getAttribute('pivot_id') !== null ? ['pivot_id' => $model->getAttribute('pivot_id')] : []),
                ...($softDeletes ? ['trashed' => method_exists($model, 'trashed') && $model->trashed() === true] : []),
            ])->all()),
            'count' => $query->count()?->toArray(),
            'page' => $page,
            'perPage' => $perPage,
            'perPageOptions' => $query->perPageOptionsInUse(),
            'hasMore' => $query->hasMorePages(),
            // The panel offers a search box only when the related Resource searches something.
            'searchable' => $resource->searchableColumns() !== [] || $resource->usesScout(),
            // The metadata of the pivot actions the panel's ticked rows can run, through the parent's via.
            'pivotActions' => $field instanceof BelongsToManyField
                ? array_map(fn (Action $action) => $action->jsonSerialize(), app(ActionMenu::class)->fieldPivotActions($field))
                : [],
        ];
    }

    /**
     * The pivot fields' cells, read from the pivot_<attribute> columns the query selected.
     *
     * @param  Relation<Model, Model, mixed>  $relation
     * @param  list<Field>  $fields
     * @return array<string, array<string, mixed>>
     */
    protected function pivotCells(Relation $relation, Model $model, array $fields): array
    {
        if (! $relation instanceof BelongsToMany || $fields === []) {
            return [];
        }

        $values = [];

        foreach ($fields as $field) {
            $values[$field->attribute()] = $model->getAttribute('pivot_'.$field->attribute());
        }

        return FieldResolver::cells($relation->newExistingPivot($values), $fields);
    }

    /**
     * Whether a dotted column reads the panel's parent itself, as customer.email does on a
     * customer's Orders panel: every row would show the same value.
     *
     * @internal
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    protected function readsParent(Field $column, string $class, Model $parent): bool
    {
        $relation = $column->throughRelation();

        if ($relation === null) {
            return false;
        }

        $model = $class::newModel();

        return $model->isRelation($relation) && ($through = $model->{$relation}()) instanceof BelongsTo && $through->getRelated() instanceof $parent;
    }
}
