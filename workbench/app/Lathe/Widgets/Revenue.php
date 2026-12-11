<?php

namespace Workbench\App\Lathe\Widgets;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;
use Lathe\Enums\Icon;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\Results\ValueResult;
use Lathe\Widgets\ValueWidget;
use Workbench\App\Models\Order;

/**
 * The order totals of the range in dollars, against the range before it. On the Orders
 * list it follows the tab, search and filters; on the dashboard it reads every order.
 */
class Revenue extends ValueWidget
{
    public function __construct()
    {
        parent::__construct();

        $this->icon(Icon::DollarSign);

        // The orders the figure adds up, over the same range, tab, search and filters.
        $this->description(function (ValueResult $result, LatheRequest $request) {
            $count = (int) $this->count($request, $this->orders($request), null, 'placed_at')->value;

            return 'From '.number_format($count).' '.Str::plural('order', $count);
        });
    }

    public function calculate(LatheRequest $request): mixed
    {
        return $this->sum($request, $this->orders($request), 'total_cents', 'placed_at')
            ->transform(fn (int|float $cents) => round($cents / 100, 2))
            ->dollars()
            ->format('.00');
    }

    /**
     * @return Builder<Model>
     */
    protected function orders(LatheRequest $request): Builder
    {
        /** @var Builder<Model> $orders */
        $orders = Order::query();

        return $this->applyFilters($request, $orders);
    }
}
