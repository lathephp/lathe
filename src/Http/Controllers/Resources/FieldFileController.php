<?php

namespace Lathe\Http\Controllers\Resources;

use Illuminate\Http\Response;
use Illuminate\Support\Arr;
use Illuminate\Support\Str;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Field\FieldContext;
use Lathe\Field\FileField;
use Lathe\Field\ImageField;
use Lathe\Field\RepeaterField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Query\QueryContext;
use Lathe\Query\ResourceQuery;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

/**
 * Download and delete the file of one record's file field. The record comes from the
 * scoped query and the disk and path from the field and the stored record, never the request.
 */
class FieldFileController
{
    use AuthorizesResources;

    public function download(LatheRequest $request, ResourceAuthorization $authorization, string $resource, string $resourceId, string $field): SymfonyResponse
    {
        $class = $this->viewableResource($request, $authorization);
        $model = (new ResourceQuery($class::make(), $request, QueryContext::Detail))->find($resourceId);

        abort_unless($authorization->allows($request->user(), $class, 'view', $model), 403, $authorization->denialMessage($class));

        $target = $class::make($model)->fieldsFor(FieldContext::Detail, $request)
            ->forContext(FieldContext::Detail, $request, $model)
            ->authorized($request)
            ->findByAttribute($field);

        // A multiple field has no per-file route.
        abort_unless($target instanceof FileField && ! ($target instanceof ImageField && $target->isMultiple()), 404);

        return $target->downloadResponse($request, $model);
    }

    /**
     * Delete the file and null its columns, leaving every other attribute. A dotted path such
     * as items.2.photo names a file inside the field's JSON value, read from the stored record.
     */
    public function destroy(LatheRequest $request, ResourceAuthorization $authorization, string $resource, string $resourceId, string $field): Response
    {
        $class = $this->viewableResource($request, $authorization);
        $model = (new ResourceQuery($class::make(), $request, QueryContext::Edit))->find($resourceId);

        abort_unless($authorization->allows($request->user(), $class, 'update', $model), 403, $authorization->denialMessage($class));

        $attribute = Str::before($field, '.');
        $nested = str_contains($field, '.') ? Str::after($field, '.') : null;

        $target = $class::make($model)->fieldsFor(FieldContext::Update, $request)
            ->forContext(FieldContext::Update, $request, $model)
            ->authorized($request)
            ->findByAttribute($attribute);

        if ($nested === null) {
            abort_unless($target instanceof FileField && $target->isDeletable() && ! ($target instanceof ImageField && $target->isMultiple()), 404);
            $file = $target;
            $path = $target->storedPath($model);

            foreach ($target->columnsThatShouldBeDeleted() as $column) {
                $model->setAttribute($column, null);
            }
        } else {
            // items.2.photo: the repeater's own file sub-field, read from the row the record stores.
            $file = $target instanceof RepeaterField ? $target->findSubField($nested) : null;
            abort_unless($file instanceof FileField && $file->isDeletable(), 404);

            $value = $model->getAttribute($attribute);
            abort_unless(is_array($value) && Arr::has($value, $nested), 404);

            $path = Arr::get($value, $nested);
            Arr::set($value, $nested, null);
            $model->setAttribute($attribute, $value);
        }

        $model->save();

        if (is_string($path) && $path !== '') {
            $file->deleteFile($request, $model, $path);
        }

        return new Response(status: 204);
    }
}
