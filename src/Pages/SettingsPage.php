<?php

namespace Lathe\Pages;

use Lathe\Http\Requests\LatheRequest;

/**
 * A page whose body is a form of fields. The panel loads the values with load(), validates a
 * save with each field's rules and hands the checked values to save(); Lathe stores nothing itself.
 */
abstract class SettingsPage extends Page
{
    /**
     * The form's items: fields, Sections and Tabs, as in a Resource's fields().
     *
     * @return list<mixed>
     */
    abstract public function fields(LatheRequest $request): array;

    /**
     * The saved values by field attribute; a field left out shows its default.
     *
     * @return array<string, mixed>
     */
    abstract public function load(): array;

    /**
     * Stores the validated values, one entry for each field the request carried.
     *
     * @param  array<string, mixed>  $values
     */
    abstract public function save(array $values): void;
}
