<?php

namespace Lathe\Field;

use Illuminate\Database\Eloquent\Model;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Resources\ResourceRegistry;
use Lathe\Resources\TrafficCop;

/**
 * Turns fields plus a record into wire values, in one pass per row.
 */
class FieldResolver
{
    /**
     * The index cells of one record, keyed by field key, each cut at its limit with its tooltip.
     * An inline cell of a dotted field also carries what its save to the related record needs.
     *
     * @param  iterable<Field>  $fields
     * @return array<string, array{value: mixed, display: string, limit?: int, tooltip?: string, updatedAt?: string|null, readOnly?: true}>
     */
    public static function cells(Model $model, iterable $fields): array
    {
        $cells = [];
        $request = app()->bound(LatheRequest::class) ? app(LatheRequest::class) : null;

        foreach ($fields as $field) {
            $cell = $field->indexCell($model);
            $relation = $field->throughRelation();

            $cells[$field->key()] = $relation !== null && $field->isInlineEditable($request)
                ? [...$cell, ...self::relatedCell($model, $relation, $request)]
                : $cell;
        }

        return $cells;
    }

    /**
     * The related record's stale-edit token, or readOnly when there is no record to save to, no
     * Resource for it, or its policy refuses the user an update.
     *
     * @internal
     *
     * @return array{updatedAt?: string|null, readOnly?: true}
     */
    protected static function relatedCell(Model $model, string $relation, ?LatheRequest $request): array
    {
        $resources = app(ResourceRegistry::class);
        $related = $model->getRelationValue($relation);
        $class = $related instanceof Model ? $resources->forModel($related::class) : null;

        if (! $related instanceof Model || $class === null) {
            return ['readOnly' => true];
        }

        return [
            ...($resources->definition($class)->usesTrafficCop() ? ['updatedAt' => TrafficCop::token($related)] : []),
            ...(app(ResourceAuthorization::class)->allows($request?->user(), $class, 'update', $related) ? [] : ['readOnly' => true]),
        ];
    }
}
