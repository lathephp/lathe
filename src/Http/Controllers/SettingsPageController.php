<?php

namespace Lathe\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Lathe\Field\BooleanField;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Field\NumericField;
use Lathe\Field\TextField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Layout\SectionPresenter;
use Lathe\Pages\PageRegistry;
use Lathe\Pages\SettingsPage;
use stdClass;

/**
 * The API of a SettingsPage: GET returns its form and values, PUT validates and saves them.
 * The page's canSee() guards both, so a refused user never reaches save().
 */
class SettingsPageController
{
    public function show(Request $request, PageRegistry $pages, string $page): JsonResponse
    {
        $found = $this->find($request, $pages, $page);
        $request = LatheRequest::createFrom($request);
        $items = $found->fields($request);
        $fields = SectionPresenter::flattenFields($items, 'Details');

        return new JsonResponse([
            'fields' => array_map(fn (Field $field) => $field->schema(FieldContext::Update, $request), $fields),
            'layout' => SectionPresenter::layout($items, new FieldCollection($fields), $request, FieldContext::Update),
            'values' => (object) [...$this->defaults($fields, $request), ...$found->load()],
        ]);
    }

    public function update(Request $request, PageRegistry $pages, string $page): JsonResponse
    {
        $found = $this->find($request, $pages, $page);
        $request = LatheRequest::createFrom($request);
        $fields = SectionPresenter::flattenFields($found->fields($request), 'Details');
        $rules = $messages = $attributes = [];

        foreach ($fields as $field) {
            $rules = [...$rules, ...$this->rules($field, $request)];
            $messages = [...$messages, ...$field->getMessages()];
            $attributes = [...$attributes, ...$field->getValidationAttributes()];
        }

        Validator::make($request->all(), $rules, $messages, $attributes)->validate();

        // Each field fills the values the way it fills a record, so a boolean is saved as true or false.
        $filled = new stdClass;
        $values = [];

        foreach ($fields as $field) {
            if ($request->has($field->attribute())) {
                $field->fill($request, $filled);
                $value = data_get($filled, $field->attribute());
                $values[$field->attribute()] = $field instanceof NumericField && is_string($value) && is_numeric($value) ? $value + 0 : $value;
            }
        }

        $found->save($values);

        return new JsonResponse(['saved' => true]);
    }

    private function find(Request $request, PageRegistry $pages, string $page): SettingsPage
    {
        $found = $pages->find($page);

        abort_unless($found instanceof SettingsPage, 404);
        abort_unless($found->authorize($request), 403);

        return $found;
    }

    /**
     * Each field's default, so the form shows it until a value is saved. A checkbox's implicit
     * false draws the same as no value, so it is left out.
     *
     * @param  list<Field>  $fields
     * @return array<string, mixed>
     */
    private function defaults(array $fields, LatheRequest $request): array
    {
        $defaults = [];

        foreach ($fields as $field) {
            $default = $field->resolveDefaultValue($request);

            if ($default !== null && $default !== false) {
                $defaults[$field->attribute()] = $default;
            }
        }

        return $defaults;
    }

    /**
     * The field's rules plus the type a setting must have, since no model column checks it:
     * a text field takes a string and a boolean field a boolean (a number field implies numeric).
     *
     * @return array<string, list<mixed>>
     */
    private function rules(Field $field, LatheRequest $request): array
    {
        $rules = $field->getRules(FieldContext::Update, $request);
        $type = match (true) {
            $field instanceof TextField => 'string',
            $field instanceof BooleanField => 'boolean',
            default => null,
        };

        // A translatable text field takes an array of locales and checks each one on its own key.
        if ($type !== null && isset($rules[$field->attribute()]) && ! in_array('array', $rules[$field->attribute()], true)) {
            $rules[$field->attribute()][] = $type;
        }

        return $rules;
    }
}
