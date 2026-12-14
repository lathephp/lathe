<?php

namespace Lathe\Field\Concerns;

/**
 * A short text drawn beside the value, such as a unit or a sign. The panel draws it in React,
 * so the stored value, the cell's display and the export stay as they were.
 */
trait HasAffixes
{
    /**
     * Text before the value: inside the input on a form, before the value on the index and detail page.
     */
    public function prefix(string $prefix): static
    {
        return $this->option('prefix', $prefix);
    }

    /**
     * Text after the value, such as "kg" or "%".
     */
    public function suffix(string $suffix): static
    {
        return $this->option('suffix', $suffix);
    }
}
