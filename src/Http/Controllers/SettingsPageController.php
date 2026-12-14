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
 * The page's canSee() guards both, so a refused user never reaches save(), and each field's
 * canSee() and readonly() hold as they do on a Resource's edit form.
 */
class SettingsPageController
{
    public function show(Request $request, PageRegistry $pages, string $page): JsonResponse
    {
        $found = $this->find($request, $pages, $page);
        $request = LatheRequest::createFrom($request);
        $items = $found->fields($request);
        $fields = $this->visible($items, $request);
        $attributes = array_flip(array_map(fn (Field $field) => $field->attribute(), $fields->all()));

        return new JsonResponse([
            'fields' => $fields->map(fn (Field $field) => $field->schema(FieldContext::Update, $request))->all(),
            'layout' => SectionPresenter::layout($items, $fields, $request, FieldContext::Update),
            // A value whose field this user may not see stays on the server.
            'values' => (object) array_intersect_key([...$this->defaults($fields, $request), ...$found->load()], $attributes),
        ]);
    }

    public function update(Request $request, PageRegistry $pages, string $page): JsonResponse
    {
        $found = $this->find($request, $pages, $page);
        $request = LatheRequest::createFrom($request);
        // A forged value for a field the user may not see, or may only read, is neither checked nor saved.
        $fields = $this->visible($found->fields($request), $request)->withoutReadonly($request)->withoutComputed()->all();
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

    /**
     * The fields an edit form shows this user: shown on update and allowed by their canSee().
     *
     * @param  list<mixed>  $items
     */
    private function visible(array $items, LatheRequest $request): FieldCollection
    {
        return (new FieldCollection(SectionPresenter::flattenFields($items, 'Details')))
            ->forContext(FieldContext::Update, $request)
            ->authorized($request);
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
     * @return array<string, mixed>
     */
    private function defaults(FieldCollection $fields, LatheRequest $request): array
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
     * A null, which the form sends for a cleared or never-set value, meets only the field's own
     * rules, as on a Resource's form.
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
        if ($type !== null && $request->input($field->attribute()) !== null && isset($rules[$field->attribute()]) && ! in_array('array', $rules[$field->attribute()], true)) {
            $rules[$field->attribute()][] = $type;
        }

        return $rules;
    }
}
