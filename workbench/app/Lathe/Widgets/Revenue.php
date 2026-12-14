<?php

namespace Workbench\App\Lathe\Widgets;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;
use Lathe\Enums\Icon;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Support\Timezone;
use Lathe\Widgets\AggregateQuery;
use Lathe\Widgets\Results\ValueResult;
use Lathe\Widgets\ValueWidget;
use Workbench\App\Lathe\Widgets\Concerns\FollowsDashboardFilters;

/**
 * The order totals of the range in dollars, against the range before it. On the Orders
 * list it follows the tab, search and filters; on the dashboard it follows Country and Status.
 */
class Revenue extends ValueWidget
{
    use FollowsDashboardFilters;

    public function __construct()
    {
        parent::__construct();

        $this->readsDashboardFilters('country', 'status');

        $this->icon(Icon::DollarSign);

        // The orders the figure adds up, over the same range, tab, search and filters.
        $this->description(function (ValueResult $result, LatheRequest $request) {
            $count = (int) $this->count($request, $this->orders($request), null, 'placed_at')->value;

            return 'From '.number_format($count).' '.Str::plural('order', $count);
        });

        // Dollars on each day of the range, 0 for a day with no orders, over the orders the figure adds up.
        $this->sparkline(function (LatheRequest $request) {
            $range = $request->query('range', 30);
            $days = is_numeric($range) && $range >= 1 && $range <= AggregateQuery::MAX_POINTS ? (int) $range : 30;

            $trend = $this->aggregateQuery($this->orders($request))
                ->sum('total_cents')
                ->dateColumn('placed_at')
                ->timezone(app(Timezone::class)->forRequest($request))
                ->byDays($days)
                ->trend();

            return array_values(array_map(fn (int|float $cents) => round($cents / 100, 2), $trend->data));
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
        return $this->applyFilters($request, $this->filteredOrders($request));
    }
}
