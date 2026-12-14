<?php

namespace Lathe\Tests\Fixtures\Widgets;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\Widget;

/**
 * A card that reads a dashboard filter it never declared.
 */
class UndeclaredProbe extends Widget
{
    protected ?string $component = 'value-widget';

    public function calculate(LatheRequest $request): mixed
    {
        return $request->dashboardFilter('country');
    }
}
