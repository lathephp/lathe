<?php

namespace Lathe\Filters;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Validator;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Http\Requests\LatheRequest;

/**
 * A small form of several inputs, as filter[key][input]=value. Each input is a field of fields(),
 * checked by that field's own rules; an empty input drops out.
 */
abstract class FormFilter extends Filter
{
    /**
     * The inputs of the form, each keyed in the URL by its attribute.
     *
     * @return list<Field>
     */
    abstract public function fields(LatheRequest $request): array;

    /**
     * @param  Builder<Model>  $query
     * @param  array<string, mixed>  $value  the inputs that hold a value, keyed by attribute
     * @return Builder<Model>
     */
    abstract public function apply(LatheRequest $request, Builder $query, mixed $value): Builder;

    public function component(): string
    {
        return 'form-filter';
    }

    /**
     * @return array<string, mixed>
     */
    public function definition(LatheRequest $request, int $threshold): array
    {
        return [
            ...parent::definition($request, $threshold),
            'fields' => array_values(array_map(fn (Field $field) => [
                ...$field->schema(FieldContext::Create, $request),
                'value' => $field->resolveDefaultValue($request),
            ], $this->inputs($request))),
        ];
    }

    /**
     * The inputs are the fields', so the form never loads them from a remote picker.
     */
    public function isRemote(LatheRequest $request, int $threshold): bool
    {
        return false;
    }

    /**
     * The inputs that hold a value, in the order of fields(). A saved tab stores this shape and
     * normalizes it again when read, so it passes unchanged.
     *
     * @return array<string, mixed>
     */
    public function normalize(LatheRequest $request, mixed $value, bool $remote): array
    {
        $inputs = $this->inputs($request);

        if (! is_array($value) || array_diff_key($value, $inputs) !== []) {
            $this->invalid();
        }

        $present = [];
        $rules = [];

        foreach ($inputs as $attribute => $field) {
            $input = $value[$attribute] ?? '';

            if ($input === '') {
                continue;
            }

            // An input is one value; a list or a map never reaches apply(), whatever the field's rules.
            if (! is_scalar($input)) {
                $this->invalid();
            }

            $present[$attribute] = $input;
            $rules[$attribute] = $field->getRules(FieldContext::Create, $request)[$attribute] ?? [];
        }

        if (Validator::make($present, $rules)->fails()) {
            $this->invalid();
        }

        return $present;
    }

    /**
     * @return array<string, Field>
     */
    protected function inputs(LatheRequest $request): array
    {
        $fields = (new FieldCollection($this->fields($request)))
            ->forContext(FieldContext::Create, $request)
            ->authorized($request);
        $inputs = [];

        foreach ($fields->all() as $field) {
            $inputs[$field->attribute()] = $field;
        }

        return $inputs;
    }
}
