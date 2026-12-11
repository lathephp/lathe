<?php

namespace Workbench\App\Lathe\Filters;

use Illuminate\Database\Eloquent\Builder;
use Lathe\Filters\Filter;
use Lathe\Http\Requests\LatheRequest;

class OrderStatus extends Filter
{
    protected const array STATUSES = ['Pending' => 'pending', 'Paid' => 'paid', 'Shipped' => 'shipped', 'Cancelled' => 'cancelled'];

    public function name(): string
    {
        return 'Status';
    }

    public function key(): string
    {
        return 'status';
    }

    public function options(LatheRequest $request): array
    {
        return self::STATUSES;
    }

    /**
     * "Status: Pending or Paid": the labels of the picked statuses, in the options' order.
     *
     * @param  string|list<string>  $value
     */
    public function indicate(mixed $value): ?string
    {
        return 'Status: '.implode(' or ', array_keys(array_intersect(self::STATUSES, (array) $value)));
    }

    public function apply(LatheRequest $request, Builder $query, mixed $value): Builder
    {
        return $query->whereIn($query->qualifyColumn('status'), (array) $value);
    }
}
