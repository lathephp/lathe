<?php

namespace Lathe\Tests\Fixtures\Widgets;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\Widget;

/**
 * A card that reads the dashboard's Country and Status and counts how often it is calculated.
 */
class FilterProbe extends Widget
{
    public static int $calls = 0;

    protected ?string $component = 'value-widget';

    public function __construct()
    {
        parent::__construct();

        $this->readsDashboardFilters('country', 'status');
    }

    public function ranges(): array
    {
        return [7 => '7 days', 30 => '30 days'];
    }

    public function calculate(LatheRequest $request): mixed
    {
        static::$calls++;

        return [
            'country' => $request->dashboardFilter('country'),
            'status' => $request->dashboardFilter('status', 'none'),
            'range' => $request->query('range'),
        ];
    }
}
