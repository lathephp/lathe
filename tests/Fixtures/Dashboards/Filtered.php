<?php

namespace Lathe\Tests\Fixtures\Dashboards;

use Lathe\Dashboards\Dashboard;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Tests\Fixtures\Widgets\OrderCount;

class Filtered extends Dashboard
{
    public function widgets(LatheRequest $request): array
    {
        return [new OrderCount];
    }

    public function filters(LatheRequest $request): array
    {
        return [
            Field::country(),
            Field::multiSelect('Status')->options(['pending' => 'Pending', 'paid' => 'Paid', 'shipped' => 'Shipped', 'cancelled' => 'Cancelled']),
        ];
    }
}
