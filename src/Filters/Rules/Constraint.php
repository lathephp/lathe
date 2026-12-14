<?php

namespace Lathe\Filters\Rules;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;
use Lathe\Search\LikeExpression;
use LogicException;
use NumberFormatter;

/**
 * One column a RuleFilter's rules may name, with the operators its type takes. A column written
 * `relation.column` is that column of a belongsTo relation's record.
 */
class Constraint
{
    /** The operators each type takes, in the order the builder lists them. */
    protected const array OPERATORS = [
        'text' => ['contains', 'not_contains', 'is', 'starts_with', 'ends_with', 'empty'],
        'number' => ['is', 'gt', 'lt', 'between', 'empty'],
        'date' => ['is', 'before', 'after', 'between', 'empty'],
        'select' => ['is', 'is_not', 'empty'],
        'boolean' => ['true', 'false'],
    ];

    /** @var array<string, string> label => value */
    protected array $options = [];

    protected ?string $currency = null;

    protected int $scale = 1;

    protected function __construct(protected string $type, protected string $label, protected string $column)
    {
        //
    }

    public static function text(string $label, ?string $column = null): self
    {
        return new self('text', $label, $column ?? Str::snake($label));
    }

    /**
     * A number column; a value is typed in the units the column holds unless asMinorUnits() says otherwise.
     */
    public static function number(string $label, ?string $column = null): self
    {
        return new self('number', $label, $column ?? Str::snake($label));
    }

    public static function date(string $label, ?string $column = null): self
    {
        return new self('date', $label, $column ?? Str::snake($label));
    }

    public static function select(string $label, ?string $column = null): self
    {
        return new self('select', $label, $column ?? Str::snake($label));
    }

    public static function boolean(string $label, ?string $column = null): self
    {
        return new self('boolean', $label, $column ?? Str::snake($label));
    }

    /**
     * A select's options, label => value; a rule's value must be one of the values.
     *
     * @param  array<string, string|int>  $options
     */
    public function options(array $options): self
    {
        $this->options = array_map(fn (string|int $value) => (string) $value, $options);

        return $this;
    }

    /**
     * Show a number's values as money in this currency, as the chip and the builder write them.
     */
    public function currency(string $code): self
    {
        $this->currency = $code;

        return $this;
    }

    /**
     * The column holds cents: a value typed as 4.50 is compared as 450.
     */
    public function asMinorUnits(): self
    {
        $this->scale = 100;

        return $this;
    }

    public function key(): string
    {
        return $this->column;
    }

    /**
     * @return list<string>
     */
    public function operators(): array
    {
        return self::OPERATORS[$this->type];
    }

    /**
     * @return array{key: string, label: string, type: string, operators: list<string>, options: list<array{label: string, value: string}>|null, currency: string|null}
     */
    public function toArray(): array
    {
        return [
            'key' => $this->column,
            'label' => $this->label,
            'type' => $this->type,
            'operators' => $this->operators(),
            'options' => $this->type === 'select'
                ? array_map(fn (string $label, string $value) => ['label' => $label, 'value' => $value], array_keys($this->options), array_values($this->options))
                : null,
            'currency' => $this->currency,
        ];
    }

    /**
     * The rule in the chip's words, as "Price > $50.00" or "Released before 2026-01-01".
     *
     * @param  string|list<string>|null  $value
     */
    public function words(string $operator, string|array|null $value): string
    {
        $shown = fn (string $side) => match ($this->type) {
            'number' => $this->currency !== null
                ? (string) (new NumberFormatter(app()->getLocale(), NumberFormatter::CURRENCY))->formatCurrency((float) $side, $this->currency)
                : (string) (new NumberFormatter(app()->getLocale(), NumberFormatter::DECIMAL))->format((float) $side),
            'select' => (string) (array_search($side, $this->options, true) ?: $side),
            default => $side,
        };

        if (is_array($value)) {
            return "{$this->label} {$shown($value[0])} – {$shown($value[1])}";
        }

        $word = match ($operator) {
            'contains' => 'contains',
            'not_contains' => 'does not contain',
            'starts_with' => 'starts with',
            'ends_with' => 'ends with',
            'empty' => 'is empty',
            'is_not' => 'is not',
            'true' => 'is true',
            'false' => 'is false',
            'before' => 'before',
            'after' => 'after',
            'gt' => '>',
            'lt' => '<',
            default => $this->type === 'number' ? '=' : 'is',
        };

        return $value === null ? "{$this->label} {$word}" : "{$this->label} {$word} {$shown($value)}";
    }

    /**
     * The value in the shape the URL keeps, or null when the operator does not take it: a string,
     * a [from, to] pair for between, and nothing for empty, true and false.
     *
     * @return array{0: bool, 1: string|list<string>|null} whether it is valid, and the value
     */
    public function check(string $operator, mixed $value): array
    {
        if (! in_array($operator, $this->operators(), true)) {
            return [false, null];
        }

        if (in_array($operator, ['empty', 'true', 'false'], true)) {
            return [$value === null, null];
        }

        if ($operator === 'between') {
            if (! is_array($value) || ! array_is_list($value) || count($value) !== 2) {
                return [false, null];
            }

            $sides = array_map(fn (mixed $side) => $this->single($side), $value);

            return in_array(null, $sides, true) ? [false, null] : [true, $sides];
        }

        $single = $this->single($value);

        return [$single !== null, $single];
    }

    /**
     * Narrow the query, a group of its own, to the rows the rule takes. A rule that negates
     * (does not contain, is not, is empty) keeps a row with no value, and on a relation a row
     * with no related record.
     *
     * @param  Builder<Model>  $query
     * @param  string|list<string>|null  $value
     */
    public function apply(Builder $query, string $operator, string|array|null $value): void
    {
        [$positive, $negated] = match ($operator) {
            'not_contains' => ['contains', true],
            'is_not' => ['is', true],
            'empty' => ['present', true],
            default => [$operator, false],
        };

        if (str_contains($this->column, '.')) {
            [$relation, $column] = explode('.', $this->column, 2);

            if (! $query->getModel()->{$relation}() instanceof BelongsTo) {
                throw new LogicException("The [{$this->column}] constraint names [{$relation}], which is not a belongsTo relation.");
            }

            $where = fn (Builder $related) => $this->where($related, $related->qualifyColumn($column), $positive, $value);
            $negated ? $query->whereDoesntHave($relation, $where) : $query->whereHas($relation, $where);

            return;
        }

        $column = $query->qualifyColumn($this->column);

        if ($negated) {
            $query->whereNull($column)->orWhereNot(fn (Builder $inner) => $this->where($inner, $column, $positive, $value));

            return;
        }

        $this->where($query, $column, $positive, $value);
    }

    /**
     * @param  Builder<Model>  $query
     * @param  string|list<string>|null  $value
     */
    protected function where(Builder $query, string $column, string $operator, string|array|null $value): void
    {
        $like = fn (string $pattern) => $query->whereRaw(new LikeExpression($column), [$pattern]);
        $escaped = is_string($value) ? addcslashes($value, '%_\\') : '';
        $number = fn (string $side) => (int) $this->scaled($side);
        $date = $this->type === 'date';

        match (true) {
            $operator === 'present' => in_array($this->type, ['text', 'select'], true)
                ? $query->whereNotNull($column)->where($column, '<>', '')
                : $query->whereNotNull($column),
            $operator === 'true' => $query->where($column, true),
            $operator === 'false' => $query->where($column, false),
            $this->type === 'text' => $like(match ($operator) {
                'contains' => "%{$escaped}%",
                'starts_with' => "{$escaped}%",
                'ends_with' => "%{$escaped}",
                default => $escaped,
            }),
            $this->type === 'select' => $query->where($column, $value),
            $operator === 'between' && is_array($value) => $date
                ? $query->whereDate($column, '>=', $value[0])->whereDate($column, '<=', $value[1])
                : $query->whereBetween($column, [$number($value[0]), $number($value[1])]),
            is_string($value) && $date => $query->whereDate($column, match ($operator) {
                'before' => '<',
                'after' => '>',
                default => '=',
            }, $value),
            is_string($value) => $query->where($column, match ($operator) {
                'gt' => '>',
                'lt' => '<',
                default => '=',
            }, $number($value)),
            default => null,
        };
    }

    /**
     * A number as its column holds it, worked out on the digits so no float rounds it: null when it
     * has more decimal places than the column's units allow, or lies outside the signed 32-bit range.
     */
    protected function scaled(string $value): ?int
    {
        $places = $this->scale === 100 ? 2 : 0;

        if (preg_match('/^(-?)(\d+)(?:\.(\d+))?$/', $value, $parts) !== 1) {
            return null;
        }

        $fraction = rtrim($parts[3] ?? '', '0');

        if (strlen($fraction) > $places) {
            return null;
        }

        $digits = ltrim($parts[2].str_pad($fraction, $places, '0'), '0');

        if (strlen($digits) > 10 || (strlen($digits) === 10 && strcmp($digits, '2147483647') > 0)) {
            return null;
        }

        return (int) ($parts[1].($digits === '' ? '0' : $digits));
    }

    /**
     * One value as the URL keeps it, or null when the type refuses it.
     */
    protected function single(mixed $value): ?string
    {
        if (is_int($value) || is_float($value)) {
            $value = (string) $value;
        }

        if (! is_string($value) || $value === '' || mb_strlen($value) > 255) {
            return null;
        }

        return match ($this->type) {
            'number' => $this->scaled($value) !== null ? $value : null,
            'date' => preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $parts) === 1 && checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]) ? $value : null,
            'select' => in_array($value, $this->options, true) ? $value : null,
            default => $value,
        };
    }
}
