<?php

namespace Lathe\Tests\Fixtures\Pages;

use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;

/**
 * A settings page with a field nobody may see and a read-only one, whose saved values load too.
 */
class GuardedPreferences extends Preferences
{
    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Store name')->required(),
            Field::text('Api secret')->canSee(fn () => false),
            Field::text('Plan')->readonly(),
        ];
    }

    public function load(): array
    {
        return ['store_name' => 'Lathe Store', 'api_secret' => 's3cret', 'plan' => 'pro'];
    }
}
