<?php

namespace Lathe\Http\Payloads;

use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Field\Avatar;
use Lathe\Field\Field;
use Lathe\Field\FieldContext;
use Lathe\Field\Relations\HasManyField;
use Lathe\Field\Relations\RelationField;
use Lathe\Http\Controllers\Resources\RelationIndexController;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceRegistry;

/**
 * A thread's entries: the newest page of a hasMany or morphMany panel's records, oldest first,
 * each with its author, its time and the related Resource's own detail fields.
 *
 * @internal
 */
class ThreadPayload
{
    /** How many entries one request reads; the server sets it, never the request. */
    public const int PAGE = 50;

    public function __construct(
        protected LatheRequest $request,
        protected ResourceAuthorization $authorization,
        protected ResourceRegistry $registry,
    ) {
        //
    }

    /**
     * `before` is an entry's id: the page then holds the entries older than it.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class  The related Resource.
     * @param  Relation<Model, Model, mixed>  $relation
     * @return array{entries: list<array<string, mixed>>, hasEarlier: bool}
     */
    public function build(string $class, Model $parent, HasManyField $field, Relation $relation): array
    {
        $resource = $class::make();
        $query = (new ResourceQuery($resource, $this->request))->forRelation($relation, $field)->scoped();
        $model = $query->getModel();
        $column = $model->getCreatedAtColumn() ?? throw new \LogicException('A thread orders its entries by their created_at column, and '.$model::class.' has none.');
        $created = $model->qualifyColumn($column);
        $key = $model->getQualifiedKeyName();
        $before = $this->request->query('before');

        if (is_string($before) && $before !== '') {
            // A key the column cannot hold, such as "abc" for a bigint, would be a 500 on PostgreSQL.
            abort_unless(ResourceQuery::holdsKey($model, $before), 404);
            $anchor = (clone $query)->whereKey($before)->first([$created, $key]);
            abort_if($anchor === null, 404);
            $at = $anchor->getAttribute($column);
            $query->where(fn (Builder $older) => $older->where($created, '<', $at)->orWhere(fn (Builder $same) => $same->where($created, $at)->where($key, '<', $anchor->getKey())));
        }

        $author = $field->threadAuthor();
        $page = $query->reorder()->orderByDesc($created)->orderByDesc($key)
            ->with($author === null ? [] : [$author])
            ->limit(self::PAGE + 1)->get();
        $hasEarlier = $page->count() > self::PAGE;
        $entries = $page->take(self::PAGE)->reverse()->values();
        $abilities = $this->authorization->abilitiesFor($this->request->user(), $class, $entries, ['delete']);

        return [
            'entries' => array_values($entries->map(fn (Model $entry) => [
                'id' => $entry->getKey(),
                'author' => $author === null ? null : $this->author($entry, $author),
                'createdAt' => $this->time($entry)?->toIso8601String(),
                'createdAtHuman' => $this->human($this->time($entry)),
                'fields' => $this->fields($class, $entry, $parent, $field, $author),
                'abilities' => ['delete' => $abilities[$this->key($entry)]['delete'] ?? false],
            ])->all()),
            'hasEarlier' => $hasEarlier,
        ];
    }

    /** @var array<int|string, array{name: string, avatar: array<string, mixed>}> The authors described so far, by key. */
    protected array $authors = [];

    /**
     * The entry's author by the related Resource that lists the author's model: its title and
     * avatar, else the model's name and its initials.
     *
     * @return array{name: string, avatar: array<string, mixed>}|null
     */
    protected function author(Model $entry, string $relation): ?array
    {
        $user = $entry->getRelationValue($relation);

        if (! $user instanceof Model) {
            return null;
        }

        return $this->authors[$this->key($user)] ??= $this->describe($user);
    }

    /**
     * @return array{name: string, avatar: array<string, mixed>}
     */
    protected function describe(Model $user): array
    {
        $class = $this->registry->forModel($user::class);
        $resource = $class === null ? null : $class::make($user);
        $name = $resource?->title() ?? $user->getAttribute('name');
        $name = is_string($name) ? $name : (string) $this->key($user);

        return [
            'name' => $name,
            'avatar' => ($resource?->resolveAvatar() ?? new Avatar(null, Avatar::initialsOf($name), [], true))->jsonSerialize(),
        ];
    }

    /**
     * The related Resource's detail fields for the entry, without the field pointing back at the
     * parent, the author's own field and any relation list.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     * @return list<array<string, mixed>>
     */
    protected function fields(string $class, Model $entry, Model $parent, HasManyField $field, ?string $author): array
    {
        $fields = $class::make($entry)->fieldsFor(FieldContext::Detail, $this->request)
            ->forContext(FieldContext::Detail, $this->request, $entry)
            ->authorized($this->request)
            ->all();

        return array_values(array_map(
            fn (Field $body) => [...$body->schema(FieldContext::Detail, $this->request, $entry), ...$body->cell($entry)],
            array_filter($fields, fn (Field $body) => ! $body instanceof RelationField || (
                ! $body->pointsBackAt($parent, $field->attribute())
                && $body->attribute() !== $author
                && ! in_array($body->kind(), RelationIndexController::PANEL_KINDS, true)
            )),
        ));
    }

    /**
     * The model's key as an array key, as ResourceAuthorization::abilitiesFor() keys its rows.
     */
    protected function key(Model $model): int|string
    {
        $key = $model->getKey();

        return is_int($key) || is_string($key) ? $key : (string) json_encode($key);
    }

    /**
     * "2 hours ago", and "just now" inside the first minute, where seconds would count up unseen.
     */
    protected function human(?CarbonInterface $time): ?string
    {
        if ($time === null) {
            return null;
        }

        $time = $time->copy()->locale('en');

        return abs($time->diffInSeconds()) < 60 ? $time->translate('diff_now') : $time->diffForHumans(null, CarbonInterface::DIFF_RELATIVE_TO_NOW);
    }

    protected function time(Model $entry): ?CarbonInterface
    {
        $column = $entry->getCreatedAtColumn();
        $value = $column === null ? null : $entry->getAttribute($column);

        return $value instanceof CarbonInterface ? $value : null;
    }
}
