<?php

namespace Workbench\App\Lathe\Lenses;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Lathe\Actions\Export\ExportAction;
use Lathe\Attributes\Lens\Search;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lenses\Lens;
use Lathe\Summaries\Summary;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;

/**
 * One row per customer: how many orders they placed and what they spent, grouped by customer_id.
 */
#[Search(['customers.name'], placeholder: 'Search customers')]
class CustomerTotals extends Lens
{
    public function fields(LatheRequest $request): array
    {
        // Fixed widths, so the Customer column takes the rest and no search or sort moves a column.
        $spent = Field::currency('Spent', 'spent_cents')->asMinorUnits()->sortable()->indexWidth(112);

        return [
            Field::text('Customer', 'customer_name')->rules('required', 'max:255')->inline()->inlineRecord(fn (Order $row) => Customer::find($row->customer_id), 'name'),
            Field::number('Orders', 'orders_count')->sortable()->indexWidth(96),
            $spent->summarize(
                Summary::using(fn (Builder $query) => DB::query()->fromSub($query, 'totals')->sum('spent_cents'))
                    ->label('Spent')
                    ->format(fn (int|float|string $cents) => (string) $spent->formatMoney((float) $cents / 100)),
            ),
        ];
    }

    /**
     * Export only: Orders' own actions write to an order by its id, which a customer's row lacks.
     */
    public function actions(LatheRequest $request): array
    {
        return [ExportAction::make()];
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
