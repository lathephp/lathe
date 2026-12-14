<?php

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

const SALES_FILTER = 'dashboard[country]=US&dashboard[status][]=paid';

function salesCard(string $card, string $query = ''): array
{
    return test()->getJson("/lathe/api/dashboards/main/widgets/{$card}?range=30&{$query}")->assertOk()->json();
}

/**
 * The orders of the 30-day range the filters name, counted here and not by a card.
 *
 * @param  list<string>  $statuses
 * @return Builder<Order>
 */
function filteredOrders(array $statuses, string $country = 'US')
{
    return Order::query()
        ->where('placed_at', '>=', CarbonImmutable::now()->startOfDay()->subDays(29))
        ->whereIn('status', $statuses)
        ->whereHas('customer', fn ($customers) => $customers->where('country', $country));
}

/**
 * One US paid order, one US pending order and one GB paid order, all placed now, so the filters
 * have rows to keep and rows to drop whatever the seed drew.
 */
function seedFilterOrders(): void
{
    $us = Customer::where('country', 'US')->firstOrFail();
    $gb = Customer::where('country', 'GB')->first() ?? Customer::create(['name' => 'Gwen Morgan', 'email' => 'gwen.morgan@example.com', 'country' => 'GB', 'credit' => '1.00', 'type' => 'person']);

    foreach ([[$us, 'paid', 12345], [$us, 'pending', 777], [$gb, 'paid', 999]] as $i => [$customer, $status, $cents]) {
        Order::create(['customer_id' => $customer->id, 'number' => "F-{$i}", 'status' => $status, 'total_cents' => $cents, 'placed_at' => now()]);
    }
}

it('follows Country and Status in Revenue, Orders and Average order', function () {
    seedFilterOrders();
    $orders = filteredOrders(['paid'])->get();
    $count = $orders->count();
    $sum = $orders->sum('total_cents') / 100;

    expect($count)->toBeGreaterThan(0);

    $revenue = salesCard('revenue', SALES_FILTER);

    expect($revenue['value']['value'])->toEqualWithDelta($sum, 0.005)
        ->and($revenue['value']['description'])->toBe('From '.number_format($count).' '.($count === 1 ? 'order' : 'orders'))
        ->and(salesCard('orders', SALES_FILTER)['value']['value'])->toBe($count)
        ->and(salesCard('average-order', SALES_FILTER)['value']['value'])->toEqualWithDelta(round($sum / $count, 2), 0.01);
});

it('follows several statuses', function () {
    seedFilterOrders();

    expect(salesCard('orders', 'dashboard[country]=US&dashboard[status][]=paid&dashboard[status][]=pending')['value']['value'])
        ->toBe(filteredOrders(['paid', 'pending'])->count())
        ->and(salesCard('orders', 'dashboard[status][]=pending')['value']['value'])->toBe(Order::where('status', 'pending')->where('placed_at', '>=', CarbonImmutable::now()->startOfDay()->subDays(29))->count());
});

it('counts only the filtered orders in Shipped', function () {
    seedFilterOrders();
    $us = Customer::where('country', 'US')->firstOrFail();
    Order::create(['customer_id' => $us->id, 'number' => 'F-9', 'status' => 'shipped', 'total_cents' => 500, 'placed_at' => now()]);
    $statuses = ['paid', 'shipped'];
    $card = salesCard('shipped', 'dashboard[country]=US&dashboard[status][]=paid&dashboard[status][]=shipped');

    expect($card['value']['target'])->toBe(filteredOrders($statuses)->count())
        ->and($card['value']['value'])->toBe(filteredOrders(['shipped'])->count())
        ->and($card['value']['value'])->toBeGreaterThan(0);
});

it('lists only the filtered customers in Top customers, counting only the filtered orders', function () {
    seedFilterOrders();
    $rows = salesCard('biggest-spenders', SALES_FILTER)['value']['rows'];
    $names = Customer::where('country', 'US')->pluck('name')->all();

    expect($rows)->not->toBeEmpty();

    foreach ($rows as $row) {
        $customer = Customer::where('name', $row['customer'])->where('country', 'US')->firstOrFail();
        $mine = filteredOrders(['paid'])->where('customer_id', $customer->id);

        expect($names)->toContain($row['customer'])
            ->and($row['orders'])->toBe($mine->count())
            ->and($row['spent'])->toEqualWithDelta($mine->sum('total_cents') / 100, 0.001);
    }
});

it('counts again when a panel edit moves a customer out of the filtered country', function () {
    seedFilterOrders();
    $us = Customer::where('country', 'US')->firstOrFail();
    $before = salesCard('orders', 'dashboard[country]=US')['value']['value'];
    $moved = filteredOrders(['pending', 'paid', 'shipped', 'cancelled'])->where('customer_id', $us->id)->count();

    expect($moved)->toBeGreaterThan(0);

    $this->putJson("/lathe/api/resources/customers/{$us->id}", ['name' => $us->name, 'email' => $us->email, 'country' => 'GB', 'type' => $us->type])->assertOk();

    expect(salesCard('orders', 'dashboard[country]=US')['value']['value'])->toBe($before - $moved);
});

it('keeps every Sales card unfiltered without a dashboard query', function () {
    seedFilterOrders();
    $since = CarbonImmutable::now()->startOfDay()->subDays(29);

    expect(salesCard('orders')['value']['value'])->toBe(Order::where('placed_at', '>=', $since)->count())
        ->and(salesCard('orders', 'dashboard[country]=US')['value']['value'])->toBeLessThan(salesCard('orders')['value']['value']);
});

it('leaves the cards that do not read the filters as they are', function () {
    seedFilterOrders();

    foreach (['revenue-per-day', 'status-share', 'ordering-countries', 'category-sales', 'orders-by-weekday', 'paid-orders', 'orders-per-day'] as $card) {
        expect(salesCard($card, SALES_FILTER))->toBe(salesCard($card));
    }
});

it('describes the filters Revenue reads and none for a card that reads none', function () {
    $cards = collect($this->getJson('/lathe/api/dashboards/main/widgets')->assertOk()->json('widgets'))->keyBy('uriKey');

    expect($cards['revenue']['dashboardFilters'])->toBe(['country', 'status'])
        ->and($cards['revenue-per-day'])->not->toHaveKey('dashboardFilters');
});

it('reads no dashboard filter in Revenue on the Orders page', function () {
    seedFilterOrders();
    $all = Order::count();

    $this->getJson('/lathe/api/resources/orders/widgets/revenue?dashboard[country]=US')->assertOk();
    expect($this->getJson('/lathe/api/resources/orders/widgets/revenue')->assertOk()->json('value.description'))->toBe('From '.number_format(Order::where('placed_at', '>=', CarbonImmutable::now()->startOfDay()->subDays(29))->count()).' orders')
        ->and($all)->toBeGreaterThan(0);
});
