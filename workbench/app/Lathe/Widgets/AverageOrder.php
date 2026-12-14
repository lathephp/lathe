<?php

namespace Workbench\App\Lathe\Widgets;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\ValueWidget;
use Workbench\App\Lathe\Widgets\Concerns\FollowsDashboardFilters;

/**
 * The average order total of the range in dollars, against the range before it.
 */
class AverageOrder extends ValueWidget
{
    use FollowsDashboardFilters;

    public function __construct()
    {
        parent::__construct();

        $this->readsDashboardFilters('country', 'status');
    }

    public function name(): string
    {
        return 'Average order';
    }

    public function calculate(LatheRequest $request): mixed
    {
        return $this->average($request, $this->filteredOrders($request), 'total_cents', 'placed_at')
            ->transform(fn (int|float $cents) => round($cents / 100, 2))
            ->dollars()
            ->format('.00');
    }
}
