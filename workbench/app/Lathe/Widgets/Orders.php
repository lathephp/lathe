<?php

namespace Workbench\App\Lathe\Widgets;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\ValueWidget;
use Workbench\App\Lathe\Widgets\Concerns\FollowsDashboardFilters;

/**
 * The orders placed in the range, against the range before it.
 */
class Orders extends ValueWidget
{
    use FollowsDashboardFilters;

    public function __construct()
    {
        parent::__construct();

        $this->readsDashboardFilters('country', 'status');
    }

    public function calculate(LatheRequest $request): mixed
    {
        return $this->count($request, $this->filteredOrders($request), null, 'placed_at');
    }
}
