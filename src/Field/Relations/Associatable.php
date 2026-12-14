<?php

namespace Lathe\Field\Relations;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;
use Lathe\Field\FormData;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Query\QueryContext;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;

/**
 * The records a relation field may offer and accept: the picker lists them and the
 * Relatable rule checks a saved key against them.
 */
class Associatable
{
    /**
     * @param  class-string<resource>  $parent  the Resource whose form holds the field
     */
    public function __construct(
        protected LatheRequest $request,
        protected string $parent,
        protected RelationField $field,
    ) {
        //
    }

    /** The morph type a morphTo picker asks for: a related Resource's uriKey. */
    protected ?string $type = null;

    /**
     * The same picker for one morph type.
     */
    /** Whether a saved value may name a trashed record when the field allows them. */
    protected bool $savedValue = false;

    /**
     * The same query for checking a saved value: a field with withTrashed() accepts trashed
     * records without the picker's with_trashed=1.
     */
    public function forSavedValue(): static
    {
        $copy = clone $this;
        $copy->savedValue = true;

        return $copy;
    }

    public function forType(?string $type): static
    {
        $copy = clone $this;
        $copy->type = $type;

        return $copy;
    }

    /**
     * The related Resource's query: its scopes, the field's relatableQuery, then the
     * parent's relatable{Model}s when it defines one, which replaces the related generic hook.
     */
    public function query(): ?ResourceQuery
    {
        $related = $this->relatedResource();

        if ($related === null) {
            return null;
        }

        $parent = $this->parent;
        $field = $this->field;
        $query = new ResourceQuery($related::make(), $this->request, QueryContext::Relatable);
        $method = 'relatable'.Str::plural(class_basename($related::newModel()));

        $hook = $field->getRelatableQuery();

        $query->relatableHooks(
            $hook === null ? null : function (LatheRequest $request, Builder $builder) use ($hook): Builder {
                /** @var Builder<Model> */
                return $hook($request, $builder, $this->formData());
            },
            method_exists($parent, $method) ? function (LatheRequest $request, Builder $builder) use ($parent, $method, $field): Builder {
                /** @var Builder<Model> */
                return $parent::$method($request, $builder, $field);
            } : null,
        );

        if ($field->allowsTrashed() && ($this->savedValue || $this->request->query('with_trashed') === '1')) {
            $query->withTrashed();
        }

        return $query;
    }

    /**
     * The form values the field's relatableQuery sees: the ones the picker sends as values[attribute],
     * else the request's whole input on a save. A value the form did not send is absent, so the query does not narrow by it.
     */
    public function formData(): FormData
    {
        $values = $this->request->query('values');

        return new FormData(is_array($values) ? $values : $this->request->all(), $this->request);
    }

    /**
     * The Resource the options come from, the one place a morphTo field picks by type.
     *
     * @return class-string<resource>|null
     */
    public function relatedResource(): ?string
    {
        return $this->field instanceof MorphToField ? $this->field->resourceForType($this->type) : $this->field->relatedResource();
    }
}
