<?php

namespace Lathe\Field;

use Closure;
use Lathe\Field\Concerns\HasAffixes;
use Lathe\Field\Contracts\FilterableField;

/**
 * A number input: min, max and step, right-aligned (centered when computed), with an optional prefix and suffix.
 */
class NumberField extends NumericField implements FilterableField
{
    use HasAffixes;

    public function __construct(string $label, string|Closure|null $attribute = null, ?Closure $resolver = null)
    {
        parent::__construct($label, $attribute, $resolver);

        $this->options += ['prefix' => null, 'suffix' => null];
    }
}
