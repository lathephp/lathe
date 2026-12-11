<?php

namespace Lathe\Http\Controllers\Resources;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\JsonResponse;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Field\FieldResolver;
use Lathe\Http\Payloads\IndexPayload;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Lenses\Lens;
use Lathe\Query\QueryContext;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceRegistry;
use Lathe\Resources\TrafficCop;
use Lathe\Resources\ValidationPipeline;

/**
 * Save one lens cell marked inlineRecord() to the record its closure returns for the row, under
 * that record's Resource: its scope, policy, hooks, audit and stale-edit token. It extends the
 * record save for that save's update flow.
 */
class LensInlineUpdateController extends InlineUpdateController
{
    public function update(LatheRequest $request, ResourceAuthorization $authorization, IndexPayload $payload, string $resource, string $lens, string $id, string $field): JsonResponse
    {
        [$class, $viewed] = $this->viewableLens($request, $authorization);
        $columns = $payload->columns($class::make(), $viewed);
        $target = collect($columns)->first(fn (Field $column) => $column->key() === $field && $column->savesToInlineRecord() && $column->isInlineEditable($request));

        abort_if($target === null, 403, Lathe::__('This field cannot be edited inline.'));

        $lensRow = $this->lensRow($request, $class, $viewed, $id);
        $found = $lensRow === null ? null : $target->inlineRecordFor($lensRow);
        $key = $found?->getKey();
        abort_unless($lensRow !== null && $found !== null && (is_int($key) || is_string($key)), 404);

        $savedClass = app(ResourceRegistry::class)->forModel($found::class);
        abort_if($savedClass === null, 403, Lathe::__('This field cannot be edited inline.'));
        // As the record's own routes ask, so a user who may not list its Resource cannot write to it here.
        abort_unless(
            $authorization->canSee($request, $savedClass) && $authorization->allows($request->user(), $savedClass, 'viewAny'),
            403,
            $authorization->denialMessage($savedClass),
        );
        // The record's own Edit query, so its Resource's scopes and tenancy hold.
        $saved = (new ResourceQuery($savedClass::make(), $request, QueryContext::Edit))->find($key);

        abort_unless(
            $authorization->allows($request->user(), $savedClass, 'update', $saved) && $authorization->allows($request->user(), $savedClass, 'inlineEdit', $saved),
            403,
            $authorization->denialMessage($savedClass),
        );

        $editing = $target->onInlineRecord();
        $request->attributes->set('lathe.writable', [$editing->attribute()]);
        $request->merge([$editing->attribute() => $request->input('value')]);

        // The lens sends no token on a row's first save, since reading every row's record would cost a query per row.
        if ($savedClass::make()->definition()->usesTrafficCop() && TrafficCop::isStale($saved, $request->input('_updated_at'))) {
            return new JsonResponse([
                'error' => 'conflict',
                'message' => Lathe::__('This record was changed by someone else since you opened it.'),
                'updatedAt' => TrafficCop::token($saved),
                'fields' => FieldResolver::cells($lensRow, $columns),
            ], 409);
        }

        (new ValidationPipeline(new FieldCollection([$editing]), $request, FieldContext::Update, $savedClass, $saved))->validate();
        $this->save($request, $savedClass, $saved, $editing);

        $toast = $target->inlineToastFor($request, $saved);

        // The lens computes its own cells, so the reply reads the row again through the lens. A save
        // that takes the row out of the list's search or filters answers from the row it read before,
        // with the saved value.
        $fresh = $this->lensRow($request, $class, $viewed, $id);

        if ($fresh === null) {
            $fresh = $lensRow;
            $fresh->setAttribute($target->attribute(), $saved->getAttribute($editing->attribute()));
        }

        return new JsonResponse([
            'field' => $target->key(),
            'fields' => FieldResolver::cells($fresh, $columns),
            'updatedAt' => TrafficCop::token($saved),
            ...($toast === null ? [] : ['toast' => $toast]),
        ]);
    }

    /**
     * The lens row the route names, through the lens's query with the list's tab, filters and search.
     * A grouped lens reads its rows from a subquery keyed by its row key; a lens of records by the key.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    protected function lensRow(LatheRequest $request, string $class, Lens $lens, string $row): ?Model
    {
        $query = (new ResourceQuery($class::make(), $request))->forLens($lens)->scoped();
        $rowKey = $lens::rowKey();
        $model = $class::newModel();

        if ($rowKey === null) {
            return ResourceQuery::holdsKey($model, $row) ? $query->whereKey($row)->first() : null;
        }

        /** @var Builder<Model> $grouped */
        // A model query with no $with or $withCount, which read record columns a group lacks.
        $grouped = $model->newModelQuery()->fromSub($query, $model->getTable());

        return $grouped->whereIn($rowKey, [$row])->first();
    }

    /**
     * The Resource and the lens the route names: 404 for an unknown lens, 403 when canSee
     * or the viewLens ability refuses it.
     *
     * @return array{0: class-string<\Lathe\Resources\Resource>, 1: Lens}
     */
    protected function viewableLens(LatheRequest $request, ResourceAuthorization $authorization): array
    {
        $class = $this->viewableResource($request, $authorization);
        $lens = collect($class::make()->lenses($request))->first(fn (Lens $lens) => $lens->uriKey() === $request->route('lens'));

        abort_if($lens === null, 404);
        abort_unless($lens->authorizedToSee($request), 403);
        abort_unless($authorization->allowsLens($request->user(), $class, $lens), 403);

        return [$class, $lens];
    }
}
