<?php

namespace Lathe\Tests\Fixtures\Pages;

use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;

/**
 * A settings page with an optional text field and a boolean that load() leaves out.
 */
class OptionalPreferences extends Preferences
{
    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Store name')->required(),
            Field::text('Tagline'),
            Field::boolean('Open'),
        ];
    }
}
