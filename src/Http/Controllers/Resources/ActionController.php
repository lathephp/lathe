<?php

namespace Lathe\Http\Controllers\Resources;

use Illuminate\Http\JsonResponse;
use Lathe\Actions\ActionMenu;
use Lathe\Actions\Step;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Field\FieldPatch;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Query\QueryContext;
use Lathe\Query\ResourceQuery;

/**
 * The Actions menu of a Resource and the modal form of one of its actions.
 */
class ActionController
{
    use AuthorizesResources;

    /**
     * The visible actions for a display, metadata only. With resourceId each action says
     * whether the user may run it on that record, read through the detail query.
     */
    public function index(LatheRequest $request, ResourceAuthorization $authorization, ActionMenu $menu): JsonResponse
    {
        $class = $this->viewableResource($request, $authorization);
        $request->validate([
            'display' => ['required', 'in:index,detail,table-row'],
            'resourceId' => ['nullable', 'string'],
        ]);
        $resourceId = $request->query('resourceId');
        $model = is_string($resourceId) ? (new ResourceQuery($class::make(), $request, QueryContext::Detail))->find($resourceId) : null;

        return new JsonResponse($menu->build($class, (string) $request->query('display'), $model));
    }

    /**
     * The modal of one action: its fields, its confirm text with :count filled in (and :title
     * with resourceId), and its metadata. 404 for an unknown action or record, 403 for one canSee hides.
     */
    public function form(LatheRequest $request, ResourceAuthorization $authorization, string $resource, string $action): JsonResponse
    {
        $class = $this->viewableResource($request, $authorization);
        $found = $class::make()->availableActions($request)->findByUriKey($action);

        abort_if($found === null, 404);
        abort_unless($found->authorizedToSee($request), 403);

        $fields = (new FieldCollection(array_values(array_filter($found->fields($request), fn (mixed $field) => $field instanceof Field))))
            ->forContext(FieldContext::Create, $request)
            ->authorized($request);
        $metadata = $found->jsonSerialize();
        $count = $request->query('count');
        $request->validate(['resourceId' => ['nullable', 'string']]);
        $resourceId = $request->query('resourceId');
        $title = null;
        $defaults = [];

        // A run on one record names it and fills the form from it, read through the detail query
        // and only for a user who may view it.
        if (is_string($resourceId)) {
            $model = (new ResourceQuery($class::make(), $request, QueryContext::Detail))->find($resourceId);

            if ($authorization->allows($request->user(), $class, 'view', $model)) {
                $title = $class::make($model)->title();
                $defaults = $found->resolveFormDefaults($model, $request);
            }
        }

        $shown = array_map(fn (Field $field) => $field->attribute(), array_values($fields->all()));
        // Each step names the shown fields it holds; a step whose fields are all hidden drops out.
        $steps = array_values(array_filter(array_map(fn (Step $step) => [
            'label' => $step->label(),
            'fields' => array_values(array_intersect(array_map(fn (mixed $field) => $field instanceof Field ? $field->attribute() : null, $step->getFields()), $shown)),
        ], $found->steps($request)), fn (array $step) => $step['fields'] !== []));

        $values = [];

        foreach ($fields as $field) {
            $values[$field->attribute()] = array_key_exists($field->attribute(), $defaults) ? $defaults[$field->attribute()] : $field->resolveDefaultValue($request);
        }

        return new JsonResponse([
            // What a field derives from the values, such as a date's Closure bound, opens worked out for them.
            'fields' => array_values($fields->map(function (Field $field) use ($request, $values) {
                $patch = new FieldPatch($field);
                $field->patchDependent($patch, $values);

                return [...$field->schema(FieldContext::Create, $request), ...$patch->jsonSerialize(), 'value' => $values[$field->attribute()]];
            })->all()),
            ...($steps === [] ? [] : ['steps' => $steps]),
            'confirmText' => is_numeric($count) ? $found->confirmTextFor((int) $count, $title) : $metadata['confirmText'],
            'action' => $metadata,
        ]);
    }
}
