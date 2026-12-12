<?php

namespace Lathe\Actions;

use Illuminate\Database\Eloquent\Model;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Field\FieldContext;
use Lathe\Field\Relations\BelongsToManyField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;

/**
 * The actions a request may see on a Resource, as the Actions menu lists them, and which of
 * them the user may run on a row. Neither reads the database or resolves an action's fields.
 */
class ActionMenu
{
    public function __construct(
        protected LatheRequest $request,
        protected ResourceAuthorization $authorization,
    ) {
        //
    }

    /**
     * The menu for one display. With a model, each action says whether the user may run it there.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     * @return array{actions: list<array<string, mixed>>, pivotActions: list<array{name: string, actions: list<array<string, mixed>>}>, counts: array{sole: int, standalone: int, resource: int}}
     */
    public function build(string $class, string $display, ?Model $model = null): array
    {
        $actions = $this->visible($class)->forDisplay($display)->menuOrder();
        $allowed = [];

        if ($model !== null) {
            foreach ($actions as $action) {
                $allowed[spl_object_id($action)] = $this->authorizedToRun($class, $action, $model);
            }

            // A record that refuses a hideWhenRefused() action leaves it out of its menu.
            $actions = $actions->reject(fn (Action $action) => $action->hidesWhenRefused() && ! $allowed[spl_object_id($action)]);
        }

        return [
            'actions' => array_map(fn (Action $action) => [
                ...$action->jsonSerialize(),
                ...($model !== null ? ['authorizedToRun' => $allowed[spl_object_id($action)]] : []),
            ], array_values($actions->all())),
            'pivotActions' => $this->pivotActions($class),
            'counts' => $actions->counts(),
        ];
    }

    /**
     * The actions a row may offer: every visible one that runs on rows, in menu order.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    public function forRows(string $class): ActionCollection
    {
        return $this->visible($class)->reject(fn (Action $action) => $action->isStandalone())->menuOrder();
    }

    /**
     * The uriKeys of the actions the user may run on one row.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     * @return list<string>
     */
    public function runnableOn(string $class, ActionCollection $actions, Model $model): array
    {
        return array_map(
            fn (Action $action) => $action->uriKey(),
            array_values($actions->filter(fn (Action $action) => $this->authorizedToRun($class, $action, $model))->all()),
        );
    }

    /**
     * A run callback decides alone; otherwise the runAction ability, and for a destructive
     * action runDestructiveAction as well. A standalone action needs no row, so it always runs.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    public function authorizedToRun(string $class, Action $action, Model $model): bool
    {
        if ($action->isStandalone()) {
            return true;
        }

        $allowed = $action->authorizedToRunOn($this->request, $model);

        if ($allowed !== null) {
            return $allowed;
        }

        $user = $this->request->user();

        return $this->authorization->allows($user, $class, 'runAction', $model, [$action])
            && (! $action->isDestructive() || $this->authorization->allows($user, $class, 'runDestructiveAction', $model, [$action]));
    }

    /**
     * The pivot actions of the Resource's belongsToMany and morphToMany fields, one group per
     * field named after its related Resource: "Tag Actions".
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     * @return list<array{name: string, actions: list<array<string, mixed>>}>
     */
    public function pivotActions(string $class): array
    {
        $groups = [];

        foreach ($class::make()->fieldsFor(FieldContext::Detail, $this->request) as $field) {
            if (! $field instanceof BelongsToManyField || ! $field->authorizedToSee($this->request)) {
                continue;
            }

            $actions = $this->fieldPivotActions($field);
            $related = $field->relatedResource();

            if ($actions !== [] && $related !== null) {
                $groups[] = [
                    'name' => Lathe::__(':resource Actions', ['resource' => $related::singularLabel()]),
                    'actions' => array_map(fn (Action $action) => $action->jsonSerialize(), $actions),
                ];
            }
        }

        return $groups;
    }

    /**
     * The actions a pivot field declares that the user may see.
     *
     * @return list<Action>
     */
    public function fieldPivotActions(BelongsToManyField $field): array
    {
        $actions = $field->getPivotActions();
        $actions = $actions instanceof \Closure ? $actions($this->request) : $actions;

        return array_values(array_filter(
            is_array($actions) ? $actions : [],
            fn (mixed $action) => $action instanceof Action && $action->authorizedToSee($this->request),
        ));
    }

    /**
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    protected function visible(string $class): ActionCollection
    {
        return $class::make()->availableActions($this->request)->authorizedToSee($this->request);
    }
}
