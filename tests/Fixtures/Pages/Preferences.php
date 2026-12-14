<?php

namespace Lathe\Tests\Fixtures\Pages;

use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Layout\Section;
use Lathe\Pages\SettingsPage;

/**
 * A settings page that keeps its values in memory and counts its saves.
 */
class Preferences extends SettingsPage
{
    /** @var array<string, mixed> */
    public static array $stored = ['store_name' => 'Lathe Store'];

    /** @var list<array<string, mixed>> */
    public static array $saves = [];

    public static function reset(): void
    {
        self::$stored = ['store_name' => 'Lathe Store'];
        self::$saves = [];
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Store name')->required()->maxlength(60),
            Section::make('Limits', [Field::number('Items per page')->min(1)]),
        ];
    }

    public function load(): array
    {
        return self::$stored;
    }

    public function save(array $values): void
    {
        self::$saves[] = $values;
        self::$stored = [...self::$stored, ...$values];
    }
}
