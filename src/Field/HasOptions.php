<?php

namespace Lathe\Field;

use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Lathe\Http\Requests\LatheRequest;
use LogicException;
use WeakMap;

/**
 * The options, search box and label display of the fields that pick from a list.
 *
 * @phpstan-require-extends Field
 */
trait HasOptions
{
    /** @var array<array-key, mixed>|Closure|class-string */
    protected array|Closure|string $optionSource = [];

    protected bool|Closure $searchable = false;

    protected bool $displayUsingLabels = false;

    protected ?RemoteOptions $remoteOptions = null;

    /**
     * @param  array<array-key, mixed>|Closure|class-string  $options  an indexed array, a value-to-label map, a BackedEnum class or a Closure returning one of them
     */
    public function options(array|Closure|string $options): static
    {
        $this->mutate();
        $this->optionSource = $options;

        return $this;
    }

    /**
     * Read the options from one column of a query that the client searches on the server, for
     * a list too long to send. With inlineUpTo, a source of that many rows or fewer is sent
     * whole, at the cost of one count per form.
     *
     * @param  Closure  $query  returns the Eloquent Builder of the rows to offer
     */
    public function remoteOptions(Closure $query, string $column = 'name', ?int $inlineUpTo = null): static
    {
        $this->mutate();
        $this->remoteOptions = new RemoteOptions($query, $column, $inlineUpTo);

        return $this;
    }

    public function remoteSource(): ?RemoteOptions
    {
        return $this->remoteOptions;
    }

    /**
     * The Builder the remote options read, fresh on each call.
     *
     * @return Builder<Model>
     */
    public function remoteQuery(?LatheRequest $request = null): Builder
    {
        $query = $this->remoteOptions === null ? null : $this->evaluate($this->remoteOptions->query, ['request' => $request ?? Evaluator::currentRequest()]);

        if (! $query instanceof Builder) {
            throw new LogicException("The remote options of the field [{$this->label}] must come from an Eloquent Builder.");
        }

        /** @var Builder<Model> $query */
        return $query;
    }

    /**
     * Whether the client searches the options on the server instead of reading them inline.
     */
    public function isRemote(): bool
    {
        return $this->remoteOptions !== null && $this->inlinedRemoteOptions() === null;
    }

    /**
     * For a field the client searches on the server: a rule that every submitted value is in
     * the source, read with one query. Null when inline options list values, where Rule::in applies.
     */
    protected function remoteValuesRule(): ?Closure
    {
        $remote = $this->remoteOptions;

        // Inline options are checked with Rule::in; an inlined source with no rows has nothing to list, so it asks the source.
        if ($remote === null || $this->optionValues() !== []) {
            return null;
        }

        return function (string $attribute, mixed $value, Closure $fail) use ($remote): void {
            $values = array_values(array_unique(array_map(
                fn (mixed $item): string => is_scalar($item) ? (string) $item : '',
                array_filter(is_array($value) ? $value : [$value], fn (mixed $item): bool => $item !== null && $item !== ''),
            )));

            if ($values !== [] && $this->remoteQuery()->whereIn($remote->column, $values)->distinct()->count($remote->column) < count($values)) {
                $message = trans('validation.in', ['attribute' => str_replace('_', ' ', $attribute)]);
                $fail(is_string($message) ? $message : 'validation.in');
            }
        };
    }

    public function displayUsingLabels(bool $show = true): static
    {
        $this->mutate();
        $this->displayUsingLabels = $show;

        return $this;
    }

    public function searchable(bool|Closure $searchable = true): static
    {
        $this->mutate();
        $this->searchable = $searchable;

        return $this;
    }

    /**
     * The options as the client draws them. A Closure runs once per request, however many
     * rows, columns and rules ask. A Closure that names the record runs once per record given,
     * and once more for the list without one.
     *
     * @return list<array{value: string, label: string, group?: string, color?: string, icon?: string}>
     */
    public function resolvedOptions(?Model $record = null): array
    {
        if ($this->remoteOptions !== null) {
            return $this->inlinedRemoteOptions() ?? [];
        }

        $source = $this->optionSource;

        if (! $source instanceof Closure) {
            return OptionList::normalize($source, $this->label);
        }

        if ($record !== null && $this->hasRecordOptions()) {
            return $this->recordOptions($source, $record);
        }

        $attributes = Evaluator::currentRequest()?->attributes;

        if ($attributes === null) {
            return OptionList::normalize($this->evaluate($source, $this->blankRecord($source)), $this->label);
        }

        $memo = $attributes->get('lathe.options');

        if (! $memo instanceof WeakMap) {
            $attributes->set('lathe.options', $memo = new WeakMap);
        }

        /** @var WeakMap<Closure, list<array{value: string, label: string, group?: string, color?: string, icon?: string}>> $memo */
        return $memo[$source] ??= OptionList::normalize($this->evaluate($source, $this->blankRecord($source)), $this->label);
    }

    /**
     * For a closure that names the record, read where there is no row (the column's list, a
     * create form, a filter, the Board's columns): a new, unsaved model of the type it names.
     *
     * @return array{record?: Model}
     */
    private function blankRecord(Closure $source): array
    {
        $class = $this->hasRecordOptions() ? Evaluator::for()->recordClass($source) : null;

        return $class === null ? [] : ['record' => new $class];
    }

    public function buildsFromRecord(): bool
    {
        return $this->hasRecordOptions();
    }

    /**
     * Whether the options come from a Closure that takes the record, so each record has its own.
     */
    public function hasRecordOptions(): bool
    {
        return $this->remoteOptions === null && $this->optionSource instanceof Closure
            && Evaluator::for()->namesRecord($this->optionSource);
    }

    /**
     * The options of one record, once per record and request while its attributes stay the same.
     *
     * @return list<array{value: string, label: string, group?: string, color?: string, icon?: string}>
     */
    private function recordOptions(Closure $source, Model $record): array
    {
        $resolve = fn (): array => OptionList::normalize($this->evaluate($source, ['record' => $record]), $this->label);
        $attributes = Evaluator::currentRequest()?->attributes;

        if ($attributes === null) {
            return $resolve();
        }

        $memo = $attributes->get('lathe.record-options');

        if (! $memo instanceof WeakMap) {
            $attributes->set('lathe.record-options', $memo = new WeakMap);
        }

        /** @var WeakMap<Closure, WeakMap<Model, array{state: array<string, mixed>, options: list<array{value: string, label: string, group?: string, color?: string, icon?: string}>}>> $memo */
        if (! isset($memo[$source])) {
            /** @var WeakMap<Model, array{state: array<string, mixed>, options: list<array{value: string, label: string, group?: string, color?: string, icon?: string}>}> $fresh */
            $fresh = new WeakMap;
            $memo[$source] = $fresh;
        }

        $records = $memo[$source];
        $state = $record->getAttributes();
        $entry = $records[$record] ?? null;

        // An inline save checks the rule before it writes and builds the reply cell after, on the same model.
        if ($entry === null || $entry['state'] !== $state) {
            $records[$record] = $entry = ['state' => $state, 'options' => $resolve()];
        }

        return $entry['options'];
    }

    /**
     * The remote options when the source is small enough to send, once per request; null when
     * the client must search them.
     *
     * @return list<array{value: string, label: string, group?: string, color?: string, icon?: string}>|null
     */
    private function inlinedRemoteOptions(): ?array
    {
        $remote = $this->remoteOptions;

        // Without a limit there is nothing to count, so building the form reads no row.
        if ($remote === null || $remote->inlineUpTo === null) {
            return null;
        }

        $inline = fn (): array => ['options' => ($values = $remote->inline($this->remoteQuery())) === null ? null : OptionList::normalize($values, $this->label)];
        $attributes = Evaluator::currentRequest()?->attributes;

        if ($attributes === null) {
            return $inline()['options'];
        }

        $memo = $attributes->get('lathe.remote-options');

        if (! $memo instanceof WeakMap) {
            $attributes->set('lathe.remote-options', $memo = new WeakMap);
        }

        /** @var WeakMap<RemoteOptions, array{options: list<array{value: string, label: string, group?: string, color?: string, icon?: string}>|null}> $memo */
        return ($memo[$remote] ??= $inline())['options'];
    }

    /**
     * @return list<string>
     */
    protected function optionValues(?Model $record = null): array
    {
        return array_column($this->resolvedOptions($record), 'value');
    }

    /**
     * The values a save may write besides the record's options: the one an undo puts back, which
     * the record's options may no longer list. InlineUpdateController grants it from a signed token.
     *
     * @return list<string>
     */
    protected function undoneValues(?LatheRequest $request): array
    {
        $granted = $request?->attributes->get('lathe.undo');

        if (! is_array($granted) || ! array_key_exists($this->key(), $granted)) {
            return [];
        }

        $value = $granted[$this->key()];

        return array_values(array_map(fn (mixed $item): string => is_scalar($item) ? (string) $item : '', is_array($value) ? $value : [$value]));
    }

    public function resolveForDisplay(object $record, ?string $attribute = null): mixed
    {
        $value = parent::resolveForDisplay($record, $attribute);

        return $this->displayUsingLabels && $this->displayCallback === null ? $this->labelled($value) : $value;
    }

    /**
     * The cell, with the record's own options when the options name the record.
     *
     * @return array{value: mixed, display: string, options?: list<array{value: string, label: string, group?: string, color?: string, icon?: string}>}
     */
    public function cell(Model $model): array
    {
        $cell = parent::cell($model);

        if (is_array($cell['value']) && array_is_list($cell['value'])) {
            $cell['display'] = implode(', ', array_filter($cell['value'], is_scalar(...)));
        }

        if ($this->hasRecordOptions()) {
            $cell['options'] = $this->resolvedOptions($model);
        }

        return $cell;
    }

    /**
     * A saved record's form and detail page offer that record's own options when they name it.
     *
     * @return array<string, mixed>
     */
    public function schema(FieldContext $context, LatheRequest $request, ?Model $model = null): array
    {
        $schema = parent::schema($context, $request, $model);

        return $model !== null && $model->exists && $this->hasRecordOptions() ? [...$schema, 'options' => $this->resolvedOptions($model)] : $schema;
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return [
            ...parent::jsonSerialize(),
            'options' => $this->resolvedOptions(),
            'searchable' => $this->decide($this->searchable, Evaluator::currentRequest(), null),
            'displayUsingLabels' => $this->displayUsingLabels,
            ...($this->isRemote() ? ['remote' => true] : []),
        ];
    }

    /**
     * A value, or the values of a list, as the labels of their options.
     */
    private function labelled(mixed $value): mixed
    {
        $labels = array_column($this->resolvedOptions(), 'label', 'value');
        $label = fn (mixed $item): mixed => is_string($item) || is_int($item) ? ($labels[$item] ?? $item) : $item;

        return is_array($value) && array_is_list($value) ? array_map($label, $value) : $label($value);
    }
}
