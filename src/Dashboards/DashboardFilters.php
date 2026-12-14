<?php

namespace Lathe\Dashboards;

use Closure;
use Illuminate\Support\Facades\Validator;
use Illuminate\Translation\PotentiallyTranslatedString;
use Illuminate\Validation\ValidationException;
use Lathe\Field\Field;
use Lathe\Field\FieldCollection;
use Lathe\Field\FieldContext;
use Lathe\Field\MultiSelectField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Preferences\UserPreference;

/**
 * The filter values of one dashboard for one request: the fields of Dashboard::filters(), the
 * values a page visit names as dashboard[attribute], and the ones the user saved.
 *
 * @internal
 */
class DashboardFilters
{
    public function __construct(protected Dashboard $dashboard, protected LatheRequest $request)
    {
        //
    }

    /**
     * The preference key a dashboard's saved filters are stored under.
     */
    public static function key(string $uriKey): string
    {
        return "dashboard-filters:{$uriKey}";
    }

    /**
     * The usable fields, keyed by attribute.
     *
     * @return array<string, Field>
     */
    public function fields(): array
    {
        $fields = (new FieldCollection($this->dashboard->filters($this->request)))
            ->forContext(FieldContext::Create, $this->request)
            ->authorized($this->request);
        $byAttribute = [];

        foreach ($fields->all() as $field) {
            $byAttribute[$field->attribute()] = $field;
        }

        return $byAttribute;
    }

    /**
     * The raw dashboard[...] query, or null when the URL has none.
     *
     * @return array<array-key, mixed>|null
     */
    public function fromQuery(): ?array
    {
        $query = $this->request->query('dashboard');

        // A plain dashboard=x is no map; key 0 is no field, so it fails as an unknown key.
        return $query === null ? null : (is_array($query) ? $query : [$query]);
    }

    /**
     * The URL's values when it names any, else the saved ones, else the fields' defaults.
     * Values in the URL are checked, so a forged one throws; a saved value that no longer fits
     * the fields is left out.
     *
     * @return array<string, mixed>
     *
     * @throws ValidationException
     */
    public function resolved(): array
    {
        $query = $this->fromQuery();

        if ($query !== null) {
            return $this->validated($query);
        }

        $saved = UserPreference::where('user_id', UserPreference::userId($this->request))->where('key', static::key($this->dashboard::uriKey()))->first();

        if ($saved !== null) {
            try {
                return $this->validated($saved->value);
            } catch (ValidationException) {
                // The fields changed since the user saved: keep each value they still accept.
                $kept = [];

                foreach ($saved->value as $key => $value) {
                    try {
                        $kept += $this->validated([$key => $value]);
                    } catch (ValidationException) {
                        //
                    }
                }

                if ($kept !== []) {
                    return $this->validated($kept);
                }
            }
        }

        $defaults = [];

        foreach ($this->fields() as $attribute => $field) {
            $defaults[$attribute] = $field->resolveDefaultValue($this->request);
        }

        return $this->present($defaults);
    }

    /**
     * The inputs that hold a value, in the order of the fields, each checked by its field's rules.
     * A key no field owns, a list where the field takes one value, or a map where it takes a
     * list, fails.
     *
     * @param  array<array-key, mixed>  $input
     * @return array<string, mixed>
     *
     * @throws ValidationException
     */
    public function validated(array $input): array
    {
        $fields = $this->fields();
        $present = $this->present($input);
        $rules = [];

        foreach ($present as $key => $value) {
            $field = $fields[$key] ?? null;

            if ($field === null) {
                // Escaped, so a key such as evil.x names itself and not a path that holds nothing.
                $rules[str_replace('.', '\.', (string) $key)] = ['prohibited'];

                continue;
            }

            $rules = [...$rules, ...$field->getRules(FieldContext::Create, $this->request)];

            if ($field instanceof MultiSelectField) {
                // A list, so the page never hands the bar a map such as {x: 'paid'}, and each option
                // once, so a forged list of 40,000 copies never reaches the URL the page builds.
                $rules[$key][] = 'list';
                $rules[$key][] = $this->distinctValues(...);
            } elseif (is_array($value)) {
                $rules[$key][] = $this->singleValue(...);
            }
        }

        Validator::make($present, $rules)->validate();

        $ordered = [];

        foreach (array_keys($fields) as $attribute) {
            if (isset($present[$attribute])) {
                $ordered[$attribute] = $present[$attribute];
            }
        }

        return $ordered;
    }

    /**
     * Saves the values, or clears the row when none is left.
     *
     * @param  array<string, mixed>  $values
     */
    public function save(array $values): void
    {
        $user = UserPreference::userId($this->request);
        $key = static::key($this->dashboard::uriKey());

        if ($values === []) {
            UserPreference::where('user_id', $user)->where('key', $key)->delete();

            return;
        }

        UserPreference::updateOrCreate(['user_id' => $user, 'key' => $key], ['value' => $values]);
    }

    /**
     * The fields' schemas, each with its current value.
     *
     * @param  array<string, mixed>  $values
     * @return list<array<string, mixed>>
     */
    public function schemas(array $values): array
    {
        return array_values(array_map(fn (Field $field) => [
            ...$field->schema(FieldContext::Create, $this->request),
            'value' => $values[$field->attribute()] ?? null,
        ], $this->fields()));
    }

    /**
     * The rule of a field that takes one value: it refuses a list.
     *
     * @param  Closure(string): PotentiallyTranslatedString  $fail
     */
    protected function singleValue(string $attribute, mixed $value, Closure $fail): void
    {
        $fail('validation.in')->translate();
    }

    /**
     * The rule of a field that takes a list: it refuses a value named twice, and a blank one,
     * which the options rule skips when the app does not trim strings.
     *
     * @param  Closure(string): PotentiallyTranslatedString  $fail
     */
    protected function distinctValues(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_array($value)) {
            return;
        }

        if (array_filter($value, fn (mixed $item) => is_string($item) && trim($item) === '') !== []) {
            $fail('validation.in')->translate();
        } elseif (count(array_unique($value, SORT_REGULAR)) !== count($value)) {
            $fail('validation.distinct')->translate();
        }
    }

    /**
     * @template TKey of array-key
     *
     * @param  array<TKey, mixed>  $input
     * @return array<TKey, mixed>
     */
    protected function present(array $input): array
    {
        return array_filter($input, fn (mixed $value) => $value !== null && $value !== '' && $value !== []);
    }
}
