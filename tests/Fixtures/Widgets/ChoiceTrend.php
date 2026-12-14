<?php

namespace Lathe\Tests\Fixtures\Widgets;

use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\Results\TrendResult;
use Lathe\Widgets\TrendWidget;

/**
 * A trend card with a choice of All, Paid or Shipped, whose one point is the choice's own number.
 */
class ChoiceTrend extends TrendWidget
{
    public static int $calls = 0;

    public function __construct()
    {
        parent::__construct();

        $this->choices(['all' => 'All', 'paid' => 'Paid', 'shipped' => 'Shipped'], 'all');
    }

    public function calculate(LatheRequest $request): mixed
    {
        static::$calls++;

        return new TrendResult(['day' => ['all' => 10, 'paid' => 6, 'shipped' => 3][$this->choice($request)]]);
    }
}
