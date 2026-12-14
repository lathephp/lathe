<?php

namespace Workbench\App\Lathe\Widgets;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\TrendWidget;
use Workbench\App\Models\Order;

/**
 * The orders placed on each day of the range, of the status the card's menu picks.
 */
class OrdersPerDay extends TrendWidget
{
    protected string|int|null $defaultRange = 30;

    public function __construct()
    {
        parent::__construct();

        $this->choices(['all' => 'All', 'paid' => 'Paid', 'shipped' => 'Shipped'], 'all');
    }

    public function ranges(): array
    {
        return [7 => '7 Days', 30 => '30 Days', 365 => '365 Days'];
    }

    public function name(): string
    {
        return 'Orders per day';
    }

    public function calculate(LatheRequest $request): mixed
    {
        $status = $this->choice($request);

        /** @var Builder<Model> $orders */
        $orders = Order::query();

        return $this->countByDays($request, $orders->when($status !== 'all', fn (Builder $query) => $query->where('status', $status)), null, 'placed_at')->showSumValue();
    }
}
