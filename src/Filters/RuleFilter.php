<?php

namespace Lathe\Filters;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Lathe\Filters\Rules\Constraint;
use Lathe\Http\Requests\LatheRequest;

/**
 * Rules a person builds: each names a constraint, an operator and a value, and the rules join with
 * AND or OR. The value is one JSON string, filter[rules]={"join":"and","rules":[{"key":..,"op":..,"value":..}]}.
 *
 * @phpstan-type RuleShape array{key: string, op: string, value?: string|list<string>}
 * @phpstan-type TreeShape array{join: string, rules: list<RuleShape|array{join: string, rules: list<RuleShape>}>}
 */
abstract class RuleFilter extends Filter
{
    /** The most rules one value holds. */
    public const int MAX_RULES = 20;

    /**
     * The columns a rule may name, each with its type's operators.
     *
     * @return list<Constraint>
     */
    abstract public function constraints(LatheRequest $request): array;

    public function name(): string
    {
        return 'Rules';
    }

    public function key(): string
    {
        return 'rules';
    }

    public function component(): string
    {
        return 'rule-filter';
    }

    /**
     * @return array<string, mixed>
     */
    public function definition(LatheRequest $request, int $threshold): array
    {
        return [
            ...parent::definition($request, $threshold),
            'constraints' => array_map(fn (Constraint $constraint) => $constraint->toArray(), $this->constraints($request)),
            'maxRules' => self::MAX_RULES,
        ];
    }

    /**
     * The constraints are declared, so the builder never loads them from a remote picker.
     */
    public function isRemote(LatheRequest $request, int $threshold): bool
    {
        return false;
    }

    /**
     * The rules as one canonical JSON string; a saved view stores it and reads it back unchanged.
     * A key, operator or value outside the declared constraints is 422 and never reaches the query.
     */
    public function normalize(LatheRequest $request, mixed $value, bool $remote): string
    {
        $tree = is_string($value) ? json_decode($value, true) : null;

        if (! is_array($tree)) {
            $this->invalid();
        }

        $constraints = $this->keyed($request);
        $count = 0;
        $group = $this->group($tree, $constraints, $count, nested: false);

        if ($count > self::MAX_RULES) {
            $this->invalid();
        }

        return (string) json_encode($group, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /**
     * @param  Builder<Model>  $query
     * @param  string  $value  the canonical string normalize() returned
     * @return Builder<Model>
     */
    public function apply(LatheRequest $request, Builder $query, mixed $value): Builder
    {
        /** @var TreeShape $tree */
        $tree = json_decode($value, true);
        $constraints = $this->keyed($request);

        // One group around the whole tree, so an OR inside never reaches past the scope and the tab.
        return $query->where(fn (Builder $group) => $this->where($group, $tree, $constraints));
    }

    /**
     * The chip: the rules in words, a group in parentheses, as "Rules: Name contains lamp or (Price > $50.00 and Category is Office)".
     */
    public function indicate(mixed $value): ?string
    {
        if (! is_string($value)) {
            return null;
        }

        /** @var TreeShape $tree */
        $tree = json_decode($value, true);

        return $this->name().': '.$this->words($tree, $this->keyed(app(LatheRequest::class)));
    }

    /**
     * @param  Builder<Model>  $query
     * @param  TreeShape  $group
     * @param  array<string, Constraint>  $constraints
     */
    protected function where(Builder $query, array $group, array $constraints): void
    {
        foreach ($group['rules'] as $rule) {
            $query->where(fn (Builder $inner) => isset($rule['rules'])
                ? $this->where($inner, $rule, $constraints)
                : $constraints[$rule['key']]->apply($inner, $rule['op'], $rule['value'] ?? null), boolean: $group['join']);
        }
    }

    /**
     * @param  TreeShape  $group
     * @param  array<string, Constraint>  $constraints
     */
    protected function words(array $group, array $constraints): string
    {
        return implode(" {$group['join']} ", array_map(
            fn (array $rule) => isset($rule['rules'])
                ? '('.$this->words($rule, $constraints).')'
                : $constraints[$rule['key']]->words($rule['op'], $rule['value'] ?? null),
            $group['rules'],
        ));
    }

    /**
     * @return array<string, Constraint>
     */
    protected function keyed(LatheRequest $request): array
    {
        $keyed = [];

        foreach ($this->constraints($request) as $constraint) {
            $keyed[$constraint->key()] = $constraint;
        }

        return $keyed;
    }

    /**
     * @param  array<array-key, mixed>  $group
     * @param  array<string, Constraint>  $constraints
     * @return array{join: string, rules: list<array<string, mixed>>}
     */
    protected function group(array $group, array $constraints, int &$count, bool $nested): array
    {
        if (array_keys($group) !== ['join', 'rules'] && array_keys($group) !== ['rules', 'join']) {
            $this->invalid();
        }

        $rules = $group['rules'];

        if (! in_array($group['join'], ['and', 'or'], true) || ! is_array($rules) || $rules === [] || ! array_is_list($rules)) {
            $this->invalid();
        }

        $checked = [];

        foreach ($rules as $rule) {
            if (! is_array($rule)) {
                $this->invalid();
            }

            // One level of groups: a group's own entries are rules.
            if (array_key_exists('rules', $rule) && ! $nested) {
                $checked[] = $this->group($rule, $constraints, $count, nested: true);

                continue;
            }

            $count++;
            $checked[] = $this->rule($rule, $constraints);
        }

        return ['join' => $group['join'], 'rules' => $checked];
    }

    /**
     * @param  array<array-key, mixed>  $rule
     * @param  array<string, Constraint>  $constraints
     * @return array<string, mixed>
     */
    protected function rule(array $rule, array $constraints): array
    {
        if (array_diff(array_keys($rule), ['key', 'op', 'value']) !== [] || ! is_string($rule['key'] ?? null) || ! is_string($rule['op'] ?? null)) {
            $this->invalid();
        }

        $constraint = $constraints[$rule['key']] ?? $this->invalid();
        [$valid, $value] = $constraint->check($rule['op'], $rule['value'] ?? null);

        if (! $valid) {
            $this->invalid();
        }

        return ['key' => $rule['key'], 'op' => $rule['op'], ...($value === null ? [] : ['value' => $value])];
    }
}
