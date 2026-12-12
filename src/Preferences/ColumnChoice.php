<?php

namespace Lathe\Preferences;

use Lathe\Field\Field;

/**
 * A user's columns of a Resource index, aged against the columns the code has now: a column
 * removed from code drops out, and one added in code shows at the end.
 */
class ColumnChoice
{
    /**
     * The preference key a Resource's column choice is saved under.
     */
    public static function key(string $uriKey): string
    {
        return "columns:{$uriKey}";
    }

    /**
     * The choice with only the code's keys, each once, the title column first and shown. Code keys the order lacks join its end,
     * hidden when the code hides them by default.
     *
     * @param  list<string>  $codeKeys
     * @param  array<array-key, mixed>  $choice
     * @param  list<string>  $hiddenByDefault
     * @return array{order: list<string>, hidden: list<string>, pinned: list<string>}
     */
    public static function age(array $codeKeys, array $choice, array $hiddenByDefault = []): array
    {
        // The first code column is the title: always shown and always first, as the picker locks it.
        $title = array_slice($codeKeys, 0, 1);
        $order = [...$title, ...array_values(array_diff(self::known($codeKeys, $choice['order'] ?? []), $title))];
        $unchosen = array_diff(self::known($codeKeys, $hiddenByDefault), $order);
        $hidden = array_values(array_diff(array_unique([...self::known($codeKeys, $choice['hidden'] ?? []), ...$unchosen]), $title));

        return [
            // Every code column has a place in the order, the hidden ones too, so the picker lists them all.
            'order' => [...$order, ...array_values(array_diff($codeKeys, $order))],
            'hidden' => $hidden,
            'pinned' => self::known($codeKeys, $choice['pinned'] ?? []),
        ];
    }

    /**
     * The keys of the columns to show, in order. With no choice that is the code's order, less the columns hidden by default.
     *
     * @param  list<string>  $codeKeys
     * @param  array<array-key, mixed>|null  $choice
     * @param  list<string>  $hiddenByDefault
     * @return list<string>
     */
    public static function visible(array $codeKeys, ?array $choice, array $hiddenByDefault = []): array
    {
        $aged = self::age($codeKeys, $choice ?? [], $hiddenByDefault);

        return array_values(array_diff($aged['order'], $aged['hidden']));
    }

    /**
     * The keys of the columns the code hides until the user ticks them.
     *
     * @internal
     *
     * @param  list<Field>  $fields
     * @return list<string>
     */
    public static function hiddenByDefault(array $fields): array
    {
        return array_values(array_map(fn (Field $field) => $field->key(), array_filter($fields, fn (Field $field) => $field->isHiddenByDefault())));
    }

    /**
     * @param  list<string>  $codeKeys
     * @return list<string>
     */
    protected static function known(array $codeKeys, mixed $keys): array
    {
        if (! is_array($keys)) {
            return [];
        }

        return array_values(array_unique(array_filter($keys, fn (mixed $key) => is_string($key) && in_array($key, $codeKeys, true))));
    }
}
