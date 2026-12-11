<?php

namespace Workbench\App\Lathe\Lenses;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Lathe\Attributes\Lens\Search;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lenses\Lens;
use Lathe\Summaries\Summary;

/**
 * One row per customer: how many orders they placed and what they spent, grouped by customer_id.
 */
#[Search(['customers.name'])]
class CustomerTotals extends Lens
{
    public function fields(LatheRequest $request): array
    {
        $spent = Field::currency('Spent', 'spent_cents')->asMinorUnits()->sortable();

        return [
            Field::text('Customer', 'customer_name'),
            Field::number('Orders', 'orders_count')->sortable(),
            $spent->summarize(
                Summary::using(fn (Builder $query) => DB::query()->fromSub($query, 'totals')->sum('spent_cents'))
                    ->label('Spent')
                    ->format(fn (int|float|string $cents) => (string) $spent->formatMoney((float) $cents / 100)),
            ),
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
