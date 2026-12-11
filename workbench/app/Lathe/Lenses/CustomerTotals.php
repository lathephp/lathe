<?php

namespace Workbench\App\Lathe\Lenses;

use Illuminate\Database\Eloquent\Builder;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lenses\Lens;

/**
 * One row per customer: how many orders they placed and what they spent, grouped by customer_id.
 */
class CustomerTotals extends Lens
{
    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Customer', 'customer_name'),
            Field::number('Orders', 'orders_count')->sortable(),
            Field::currency('Spent', 'spent_cents')->asMinorUnits()->sortable(),
        ];
    }

    public static function query(LatheRequest $request, Builder $query): Builder
    {
        return $query->join('customers', 'customers.id', '=', 'orders.customer_id')
            ->select('orders.customer_id', 'customers.name as customer_name')
            ->selectRaw('count(*) as orders_count')
            ->selectRaw('sum(orders.total_cents) as spent_cents')
            ->groupBy('orders.customer_id', 'customers.name');
    }

    public static function rowKey(): ?string
    {
        return 'customer_id';
    }
}
