<?php

namespace Lathe\Http\Controllers\Resources;

use BackedEnum;
use Closure;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\ValidationException;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Events\ResourceUpdated;
use Lathe\Field\Contracts\PrimesForPage;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Field\FieldResolver;
use Lathe\Field\MultiSelectField;
use Lathe\Field\Relations\MorphToField;
use Lathe\Field\SelectField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Menu\Navigation;
use Lathe\Query\QueryContext;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceRegistry;
use Lathe\Resources\RowTone;
use Lathe\Resources\TrafficCop;
use Lathe\Resources\ValidationPipeline;
use Lathe\Widgets\WidgetCache;

/**
 * Save one index cell in place: the full update flow for one field, validated by that
 * field's rules alone, answering with the row's fresh cells and its new token.
 */
class InlineUpdateController
{
    use AuthorizesResources;

    public function __invoke(LatheRequest $request, ResourceAuthorization $authorization, string $resource, string $resourceId, string $field): JsonResponse
    {
        $class = $this->viewableResource($request, $authorization);
        $model = (new ResourceQuery($class::make(), $request, QueryContext::Edit))->find($resourceId);

        abort_unless(
            $authorization->allows($request->user(), $class, 'update', $model) && $authorization->allows($request->user(), $class, 'inlineEdit', $model),
            403,
            $authorization->denialMessage($class),
        );

        $columns = $class::make($model)->fieldsFor(FieldContext::Index, $request)->forContext(FieldContext::Index, $request)->authorized($request);
        $target = $columns->first(fn (Field $column) => $column->key() === $field && $column->isInlineEditable($request));

        abort_if($target === null, 403, Lathe::__('This field cannot be edited inline.'));

        // A dotted cell (customer.email) saves to the row's belongsTo record, under that record's
        // Resource: its policy, rules, hooks, audit and stale-edit token.
        [$savedClass, $saved, $editing] = [$class, $model, $target];
        $relation = $target->throughRelation();

        if ($relation !== null) {
            abort_unless($model->isRelation($relation) && $model->{$relation}() instanceof BelongsTo, 403, Lathe::__('This field cannot be edited inline.'));
            $saved = $model->getRelationValue($relation);

            if (! $saved instanceof Model) {
                throw ValidationException::withMessages([$target->key() => Lathe::__('This field cannot be edited inline.')]);
            }

            $savedClass = app(ResourceRegistry::class)->forModel($saved::class);
            abort_if($savedClass === null, 403, Lathe::__('This field cannot be edited inline.'));
            abort_unless($authorization->allows($request->user(), $savedClass, 'update', $saved), 403, $authorization->denialMessage($savedClass));
            $editing = $target->onRelatedRecord();
        }

        // Only the edited cell is the user's to write; its conditions read the rest from the record.
        $request->attributes->set('lathe.writable', [$target->attribute()]);
        // A morphTo cell sends its type beside the record key.
        $request->merge([$editing->attribute() => $target instanceof MorphToField
            ? ['type' => $request->input('type'), 'id' => $request->input('value')]
            : $request->input('value')]);
        abort_if($target->isReadonly($request, $model) || ! $target->isVisibleFor($request, $model), 403, Lathe::__('This field cannot be edited inline.'));

        if ($savedClass::make()->definition()->usesTrafficCop() && TrafficCop::isStale($saved, $request->input('_updated_at'))) {
            $tone = RowTone::of($class, $class::make($model), $model);

            return new JsonResponse([
                'error' => 'conflict',
                'message' => Lathe::__('This record was changed by someone else since you opened it.'),
                'updatedAt' => TrafficCop::token($saved),
                'fields' => FieldResolver::cells($model, $columns),
                ...($tone === null ? [] : ['tone' => $tone]),
            ], 409);
        }

        $undoable = ($target instanceof SelectField || $target instanceof MultiSelectField) && $target->hasRecordOptions();

        if ($undoable && $this->undoes($request, $class, $model, $target)) {
            // The value this undo puts back passes the options rule, though the record's options no longer list it.
            $request->attributes->set('lathe.undo', [$target->key() => $request->input('value')]);
        }

        // The value took the field's own key above, so the normal parse and validate path runs.
        (new ValidationPipeline(new FieldCollection([$editing]), $request, FieldContext::Update, $savedClass, $saved))->validate();

        $before = $undoable ? $this->stored($target->resolve($model)) : null;
        $this->save($request, $savedClass, $saved, $editing);
        // The Resource's sidebar badge, such as a count of pending orders, shows the save at once.
        app(Navigation::class)->forgetBadge($request, '/'.trim(Lathe::path(), '/').'/resources/'.$class::uriKey());

        $toast = $target->inlineToastFor($request, $model);

        $tone = RowTone::of($class, $class::make($model), $model);
        // The saved model lacks the list's aggregates and counts, such as Customers' Spent and
        // Orders, so the cells come from the record read and primed as a list row.
        $row = (new ResourceQuery($class::make(), $request))->indexRow($resourceId) ?? $model;

        foreach ($columns as $column) {
            if ($column instanceof PrimesForPage) {
                $column->primeForPage((new Collection)->push($row));
            }
        }

        return new JsonResponse([
            'field' => $target->key(),
            'fields' => FieldResolver::cells($row, $columns),
            'updatedAt' => TrafficCop::token($model),
            // The save may change the row's tone, as a cancelled order turns muted.
            ...($tone === null ? [] : ['tone' => $tone]),
            ...($toast === null ? [] : ['toast' => $toast]),
            // The record's options may not list the value this save replaced; this token lets its undo put it back.
            ...($undoable ? ['undo' => Crypt::encryptString((string) json_encode([
                'user' => $this->stored($request->user()?->getAuthIdentifier()),
                'resource' => $class::uriKey(),
                'id' => $this->stored($model->getKey()),
                'field' => $target->key(),
                'value' => $before,
                'wrote' => $this->stored($target->resolve($model)),
            ]))] : []),
        ]);
    }

    /**
     * Whether the request undoes a save of this field: its signed token names this user, record
     * and field and the value that save replaced, and the field still holds the value that save wrote.
     * The field, not the record's timestamp, so undoing two saves in turn reaches the older one.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    protected function undoes(LatheRequest $request, string $class, Model $model, Field $field): bool
    {
        $token = $request->input('_undo');

        try {
            // JSON, never a serialized value: nothing the client sends is unserialized.
            $grant = is_string($token) ? json_decode(Crypt::decryptString($token), true) : null;
        } catch (DecryptException) {
            return false;
        }

        return is_array($grant)
            && ($grant['user'] ?? null) === $this->stored($request->user()?->getAuthIdentifier())
            && ($grant['resource'] ?? null) === $class::uriKey()
            && ($grant['id'] ?? null) === $this->stored($model->getKey())
            && ($grant['field'] ?? null) === $field->key()
            && ($grant['wrote'] ?? null) === $this->stored($field->resolve($model))
            && ($grant['value'] ?? null) === $this->stored($request->input('value'));
    }

    /**
     * A value as a save sends it: an enum as its value, a list as its values in order.
     */
    protected function stored(mixed $value): mixed
    {
        if ($value instanceof BackedEnum) {
            return (string) $value->value;
        }

        if (is_array($value)) {
            $values = array_map(fn (mixed $item): mixed => $this->stored($item), array_values($value));
            sort($values);

            return $values;
        }

        return is_scalar($value) ? (string) $value : $value;
    }

    /**
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    protected function save(LatheRequest $request, string $class, Model $model, Field $field): void
    {
        $model->getConnection()->transaction(function () use ($request, $class, $model, $field) {
            $class::beforeUpdate($request, $model);
            $original = $model->getOriginal();
            $callback = $field->fill($request, $model);
            $model->save();

            if ($callback instanceof Closure) {
                $callback();
            }

            $changes = $model->getChanges();
            event(new ResourceUpdated($model, $class, array_intersect_key($original, $changes), $changes));
        });

        app(WidgetCache::class)->flushTables([$model->getTable()]);
        $class::afterUpdate($request, $model);
    }
}
