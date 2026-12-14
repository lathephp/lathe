<?php

namespace Workbench\App\Lathe\Widgets;

use Illuminate\Database\Eloquent\Builder;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\TableWidget;
use Workbench\App\Lathe\Widgets\Concerns\CountsRangeDays;
use Workbench\App\Models\Customer;

/**
 * The 5 customers with the highest order totals in the range, as a table of their orders and money spent.
 */
class BiggestSpenders extends TableWidget
{
    use CountsRangeDays;

    public function __construct()
    {
        parent::__construct();

        // The rows come from a plain query, so the card names the tables it reads.
        $this->cacheTags(['customers', 'orders']);
        $this->readsDashboardFilters('country', 'status');
    }

    public function name(): string
    {
        return 'Top customers';
    }

    public function columns(): array
    {
        return [
            ['key' => 'customer', 'label' => 'Customer'],
            ['key' => 'orders', 'label' => 'Orders', 'align' => 'right', 'sortable' => true],
            ['key' => 'spent', 'label' => 'Spent', 'align' => 'right', 'sortable' => true, 'summary' => 'sum', 'prefix' => '$', 'format' => '.00'],
        ];
    }

    public function rows(LatheRequest $request): array
    {
        $since = $this->rangeStart($request);
        $country = $request->dashboardFilter('country');
        $statuses = $request->dashboardFilter('status');
        $inRange = fn (Builder $query) => $query->where('placed_at', '>=', $since)->when(is_array($statuses), fn (Builder $orders) => $orders->whereIn('status', $statuses));
        $sort = $this->sortKey($request);
        // Only customers with an order in the range: a sum over none is NULL, which the drivers order apart.
        $customers = Customer::whereHas('orders', $inRange)
            ->when(is_string($country), fn (Builder $query) => $query->where('country', $country))
            ->withCount(['orders' => $inRange])
            ->withSum(['orders' => $inRange], 'total_cents')
            // The aliases of the two aggregates; with no sort the biggest spenders come first.
            ->orderBy($sort === 'orders' ? 'orders_count' : 'orders_sum_total_cents', $sort === null ? 'desc' : $this->sortDirection($request))
            ->orderBy('id')
            ->limit(5)
            ->get();
        $rows = [];

        foreach ($customers as $customer) {
            $count = $customer->getAttribute('orders_count');
            $cents = $customer->getAttribute('orders_sum_total_cents');

            $rows[] = [
                'customer' => $customer->name,
                'orders' => is_numeric($count) ? (int) $count : 0,
                'spent' => is_numeric($cents) ? $cents / 100 : 0,
            ];
        }

        return $rows;
    }
}
