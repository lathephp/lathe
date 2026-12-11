<?php

namespace Lathe\Rules;

use Closure;
use DateTimeInterface;
use Illuminate\Contracts\Validation\DataAwareRule;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * A date's min or max that another field of the same form decides: the bound is worked out
 * from the values being checked, so a forged run meets the bound the picker showed.
 */
class DateBound implements DataAwareRule, ValidationRule
{
    /** @var array<array-key, mixed> */
    protected array $data = [];

    /**
     * @param  'min'|'max'  $side
     * @param  Closure(array<array-key, mixed>): (string|DateTimeInterface|null)  $bound
     */
    public function __construct(protected string $side, protected Closure $bound)
    {
        //
    }

    /**
     * The day the bound falls on for these values, Y-m-d, or null when it sets none.
     *
     * @param  array<array-key, mixed>  $values
     */
    public static function resolve(Closure $bound, array $values): ?string
    {
        $day = $bound($values);

        return $day instanceof DateTimeInterface ? $day->format('Y-m-d') : (is_string($day) && $day !== '' ? $day : null);
    }

    /**
     * @param  array<array-key, mixed>  $data
     */
    public function setData(array $data): static
    {
        $this->data = $data;

        return $this;
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $bound = self::resolve($this->bound, $this->data);

        // A value that is not a Y-m-d day fails date_format, which the field adds itself.
        if ($bound === null || ! is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            return;
        }

        if ($this->side === 'min' && $value < $bound) {
            $fail('validation.after_or_equal')->translate(['date' => $bound]);
        }

        if ($this->side === 'max' && $value > $bound) {
            $fail('validation.before_or_equal')->translate(['date' => $bound]);
        }
    }
}
