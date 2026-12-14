<?php

namespace Workbench\App\Lathe\Widgets\Concerns;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Models\Order;

/**
 * The orders the Sales dashboard's Country and Status leave. On a Resource page the filters are
 * not set, and every order stays.
 */
trait FollowsDashboardFilters
{
    /**
     * @return Builder<Model>
     */
    protected function filteredOrders(LatheRequest $request): Builder
    {
        $country = $request->dashboardFilter('country');
        $statuses = $request->dashboardFilter('status');

        // The country is read through the customers table, which the aggregate's own tags miss.
        if (is_string($country)) {
            $this->cacheTags(['customers']);
        }

        /** @var Builder<Model> $orders */
        $orders = Order::query();

        return $orders
            ->when(is_string($country), fn (Builder $query) => $query->whereHas('customer', fn (Builder $customers) => $customers->where('country', $country)))
            ->when(is_array($statuses), fn (Builder $query) => $query->whereIn('status', $statuses));
    }
}
