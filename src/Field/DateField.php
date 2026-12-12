<?php

namespace Lathe\Field;

use Closure;
use DateTimeImmutable;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Model;
use Lathe\Field\Contracts\FilterableField;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Rules\DateBound;
use LogicException;

/**
 * A calendar day. It travels as Y-m-d with no timezone, so no zone moves it. The model must cast
 * the column to date; a field on a model without that cast throws a LogicException when it
 * resolves or fills. min and max become the after_or_equal and before_or_equal rules.
 */
class DateField extends Field implements FilterableField
{
    protected string $component = 'date-field';

    protected const string FORMAT = 'Y-m-d';

    /** @var array<'min'|'max', Closure> */
    protected array $boundCallbacks = [];

    public function __construct(string $label, string|Closure|null $attribute = null, ?Closure $resolver = null)
    {
        parent::__construct($label, $attribute, $resolver);
        $this->options = [...$this->options, 'min' => null, 'max' => null];
    }

    /**
     * The first day the picker allows. A Closure takes the form's values by attribute and
     * returns the day, so it follows the fields dependsOn() names.
     */
    public function min(string|DateTimeInterface|Closure $min): static
    {
        return $this->setBound('min', $min);
    }

    /**
     * The last day the picker allows; a Closure as for min().
     */
    public function max(string|DateTimeInterface|Closure $max): static
    {
        return $this->setBound('max', $max);
    }

    /**
     * Each Closure bound, worked out for the form's values, as the patch the browser applies.
     */
    public function patchDependent(FieldPatch $patch, array $values): void
    {
        if (isset($this->boundCallbacks['min'])) {
            $patch->min(DateBound::resolve($this->boundCallbacks['min'], $values));
        }

        if (isset($this->boundCallbacks['max'])) {
            $patch->max(DateBound::resolve($this->boundCallbacks['max'], $values));
        }
    }

    /**
     * @param  'min'|'max'  $side
     */
    protected function setBound(string $side, string|DateTimeInterface|Closure $bound): static
    {
        $this->mutate();

        if ($bound instanceof Closure) {
            $this->boundCallbacks[$side] = $bound;

            // The field's own JSON never carries a Closure; the form and the lookup send the day.
            return $this->option($side, null);
        }

        unset($this->boundCallbacks[$side]);

        return $this->option($side, $this->bound($bound));
    }

    /**
     * The input's step: days for a date, seconds for a date-time.
     */
    public function step(int $step): static
    {
        return $this->option('step', max(1, $step));
    }

    protected function supportsInline(): bool
    {
        return true;
    }

    public function resolve(object $record, ?string $attribute = null): mixed
    {
        if ($this->resolveCallback === null) {
            $this->assertCast($record);
        }

        $raw = $this->resolveCallback === null ? $this->lifecycle->extract($record, $attribute ?? $this->attribute) : null;

        // A JSON key has no cast to vouch for it, so only a stored Y-m-d string reads as a day.
        if ($this->resolveCallback === null && $this->isJsonPath()) {
            $day = is_string($raw) ? DateTimeImmutable::createFromFormat('!'.static::FORMAT, $raw) : false;

            return $day !== false && $day->format(static::FORMAT) === $raw ? $raw : null;
        }

        return $raw instanceof DateTimeInterface ? $raw->format(static::FORMAT) : parent::resolve($record, $attribute);
    }

    public function fill(LatheRequest $request, object $model, ?string $requestAttribute = null): ?Closure
    {
        $this->assertCast($model);

        return parent::fill($request, $model, $requestAttribute);
    }

    /**
     * @return list<mixed>
     */
    protected function impliedRules(): array
    {
        return array_values(array_filter([
            'date_format:'.static::FORMAT,
            $this->options['min'] === null ? null : "after_or_equal:{$this->optionText('min')}",
            $this->options['max'] === null ? null : "before_or_equal:{$this->optionText('max')}",
            ...array_map(fn (string $side, Closure $bound) => new DateBound($side, $bound), array_keys($this->boundCallbacks), $this->boundCallbacks),
        ]));
    }

    protected function bound(string|DateTimeInterface $bound): string
    {
        return $bound instanceof DateTimeInterface ? $bound->format(static::FORMAT) : $bound;
    }

    protected function optionText(string $name): string
    {
        $value = $this->options[$name];

        return is_string($value) ? $value : '';
    }

    /**
     * A Date column the model does not cast to date would hand back a string the field cannot trust.
     */
    protected function assertCast(object $record): void
    {
        if (! $record instanceof Model || $this->isJsonPath()) {
            return;
        }

        if (! self::castsToDay($record, $this->attribute)) {
            throw new LogicException("The date field [{$this->attribute}] needs a date cast on ".$record::class.'.');
        }
    }

    /**
     * Whether the attribute is one key of a JSON column (details->since), which has no cast of its own.
     *
     * @internal
     */
    protected function isJsonPath(): bool
    {
        return str_contains($this->attribute, '->');
    }

    /**
     * Whether the model casts the attribute to a calendar day: date, immutable_date, or either
     * with a format. Such a value is a day that no time zone moves.
     *
     * @internal
     */
    public static function castsToDay(Model $model, string $attribute): bool
    {
        return preg_match('/^(immutable_)?date(:.*)?\z/', $model->getCasts()[$attribute] ?? '') === 1;
    }
}
