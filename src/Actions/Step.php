<?php

namespace Lathe\Actions;

/**
 * One step of an action's form: a label and the fields it shows. The dialog shows one step at a
 * time; Run sends every step's values at once, and the server checks them all.
 */
class Step
{
    /** @var list<mixed> */
    protected array $fields = [];

    final public function __construct(protected string $label) {}

    public static function make(string $label): static
    {
        return new static($label);
    }

    /**
     * @param  list<mixed>  $fields
     */
    public function fields(array $fields): static
    {
        $this->fields = $fields;

        return $this;
    }

    public function label(): string
    {
        return $this->label;
    }

    /**
     * @return list<mixed>
     */
    public function getFields(): array
    {
        return $this->fields;
    }
}
