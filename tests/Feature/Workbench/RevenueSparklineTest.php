<?php

use Carbon\CarbonImmutable;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * The dollars of the orders placed on each of the last $days days, oldest first, one query a day.
 *
 * @return list<float>
 */
function revenueByDay(int $days, ?string $country = null): array
{
    $zone = config('app.timezone');
    $today = CarbonImmutable::now($zone)->startOfDay();
    $points = [];

    for ($back = $days - 1; $back >= 0; $back--) {
        $start = $today->subDays($back);
        $orders = Order::query()->whereBetween('placed_at', [$start->utc(), $start->endOfDay()->utc()]);

        if ($country !== null) {
            $orders->whereHas('customer', fn ($customers) => $customers->where('country', $country));
        }

        $points[] = $orders->sum('total_cents') / 100;
    }

    return $points;
}

function revenueCard(string $query): array
{
    return test()->getJson("/lathe/api/dashboards/main/widgets/revenue?{$query}")->assertOk()->json('value');
}

it('draws revenue per day of the range under the figure, empty days as 0', function () {
    $customer = Customer::where('country', 'US')->firstOrFail();
    // A quiet day, whatever the seed drew.
    Order::query()->whereBetween('placed_at', [now()->subDays(5)->startOfDay()->utc(), now()->subDays(5)->endOfDay()->utc()])->delete();
    Order::create(['customer_id' => $customer->id, 'number' => 'SP-1', 'status' => 'paid', 'total_cents' => 12345, 'placed_at' => now()]);
    Order::create(['customer_id' => $customer->id, 'number' => 'SP-2', 'status' => 'paid', 'total_cents' => 5000, 'placed_at' => now()->subDays(3)]);

    $card = revenueCard('range=7');

    expect($card['sparkline'])->toHaveCount(7)
        ->and(array_map('floatval', $card['sparkline']))->toEqualWithDelta(revenueByDay(7), 0.005)
        ->and(array_sum($card['sparkline']))->toEqualWithDelta($card['value'], 0.01)
        ->and($card['sparkline'][6])->toBeGreaterThanOrEqual(123.45)
        ->and($card['sparkline'][1])->toEqual(0)
        ->and($card)->toHaveKeys(['value', 'previous', 'change', 'description']);
});

it('gives one point a day for a 30 day range', function () {
    expect(revenueCard('range=30')['sparkline'])->toHaveCount(30);
});

it('follows the dashboard filters in the line', function () {
    $us = Customer::where('country', 'US')->firstOrFail();
    $other = Customer::where('country', '!=', 'US')->firstOrFail();
    Order::create(['customer_id' => $us->id, 'number' => 'SP-3', 'status' => 'paid', 'total_cents' => 7000, 'placed_at' => now()]);
    Order::create(['customer_id' => $other->id, 'number' => 'SP-4', 'status' => 'paid', 'total_cents' => 9000, 'placed_at' => now()]);

    $all = revenueCard('range=30');
    $filtered = revenueCard('range=30&dashboard[country]=US');

    expect(array_sum($filtered['sparkline']))->toEqualWithDelta($filtered['value'], 0.01)
        ->and(array_map('floatval', $filtered['sparkline']))->toEqualWithDelta(revenueByDay(30, 'US'), 0.005)
        ->and(array_sum($filtered['sparkline']))->toBeLessThan(array_sum($all['sparkline']));
});

it('keeps the line to the orders the Orders list shows', function () {
    $card = test()->getJson('/lathe/api/resources/orders/widgets/revenue?range=7')->assertOk()->json('value');

    expect($card['sparkline'])->toHaveCount(7);
});

it('adds up to the figure when the request names no range', function () {
    foreach (['/lathe/api/dashboards/main/widgets/revenue', '/lathe/api/resources/orders/widgets/revenue'] as $url) {
        $card = test()->getJson($url)->assertOk()->json('value');

        expect(array_sum($card['sparkline']))->toEqualWithDelta($card['value'], 0.01);
    }
});
