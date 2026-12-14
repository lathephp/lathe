<?php

namespace Lathe\Tests\Fixtures\Dashboards;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\Widget;

/**
 * The Filtered dashboard with the cards a test sets.
 */
class FilteredCards extends Filtered
{
    /** @var list<Widget>|null */
    public static ?array $widgets = null;

    public function widgets(LatheRequest $request): array
    {
        return static::$widgets ?? [];
    }
}
