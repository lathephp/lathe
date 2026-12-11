<?php

namespace Workbench\App\Lathe\Widgets;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\ValueWidget;
use Workbench\App\Models\Order;

/**
 * The order totals of the range in dollars, against the range before it. On the Orders
 * list it follows the tab, search and filters; on the dashboard it reads every order.
 */
class Revenue extends ValueWidget
{
    public function calculate(LatheRequest $request): mixed
    {
        /** @var Builder<Model> $orders */
        $orders = Order::query();

        return $this->sum($request, $this->applyFilters($request, $orders), 'total_cents', 'placed_at')
            ->transform(fn (int|float $cents) => round($cents / 100, 2))
            ->dollars()
            ->format('.00');
    }
}
