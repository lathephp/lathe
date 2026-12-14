<?php

namespace Lathe\Tests\Fixtures\Widgets;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\Widget;

/**
 * A card that declares no dashboard filter and counts how often it is calculated.
 */
class PlainProbe extends Widget
{
    public static int $calls = 0;

    protected ?string $component = 'value-widget';

    public function calculate(LatheRequest $request): mixed
    {
        return ++static::$calls;
    }
}
