<?php

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Lathe\Widgets\Revenue;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->actingAs(User::factory()->create(['email' => 'admin@lathephp.com']));

    $customer = DB::table('customers')->insertGetId(['name' => 'Ada', 'email' => 'ada@example.com', 'created_at' => now(), 'updated_at' => now()]);

    foreach ([['ORD-1001', 'pending', 1000], ['ORD-1002', 'pending', 1000], ['ORD-1003', 'paid', 500]] as [$number, $status, $cents]) {
        DB::table('orders')->insert([
            'customer_id' => $customer, 'number' => $number, 'status' => $status, 'total_cents' => $cents,
            'placed_at' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    $descriptor = collect($this->getJson('/lathe/api/resources/orders/widgets')->assertOk()->json('widgets'))->firstWhere('uriKey', 'revenue');
    $this->range = $descriptor['defaultRange'];
});

/**
 * The Revenue card's figure for a card URL on Orders or on the Sales dashboard.
 */
function revenueAt(string $base, string $query = ''): mixed
{
    return test()->getJson($base.'/revenue?range='.test()->range.$query)->assertOk()->json('value.value');
}

it('reads the active tab on the Orders Revenue card', function () {
    $orders = '/lathe/api/resources/orders/widgets';

    expect(revenueAt($orders, '&tab=pending'))->toEqual(20.0)
        ->and(revenueAt($orders))->toEqual(25.0);
});

it('reads the search on the Orders Revenue card', function () {
    expect(revenueAt('/lathe/api/resources/orders/widgets', '&q=ORD-1001'))->toEqual(10.0);
});

it('does not serve the Pending tab from the All tab cache', function () {
    $orders = '/lathe/api/resources/orders/widgets';

    expect(revenueAt($orders))->toEqual(25.0)
        ->and(revenueAt($orders, '&tab=pending'))->toEqual(20.0);
});

it('reads the same figure on the Sales dashboard with or without a tab or search', function () {
    $sales = '/lathe/api/dashboards/main/widgets';

    expect(revenueAt($sales, '&tab=pending&q=ORD-1001'))->toEqual(revenueAt($sales))
        ->and(revenueAt($sales))->toEqual(25.0);
});

/**
 * The response of a card URL on Orders or on the Sales dashboard.
 *
 * @return array<string, mixed>
 */
function cardAt(string $base, string $card, string $query = ''): array
{
    return test()->getJson($base.'/'.$card.'?range='.test()->range.$query)->assertOk()->json();
}

it('names the Pending tab as the Revenue card scope', function () {
    $card = cardAt('/lathe/api/resources/orders/widgets', 'revenue', '&tab=pending');

    expect($card['value']['value'])->toEqual(20.0)
        ->and($card['scope'])->toBe('Pending');
});

it('says Filtered when a search narrows the Revenue card, with or without a tab', function () {
    $orders = '/lathe/api/resources/orders/widgets';
    $searched = cardAt($orders, 'revenue', '&q=ORD-1001');
    $both = cardAt($orders, 'revenue', '&tab=pending&q=ORD-1001');

    expect($searched['value']['value'])->toEqual(10.0)
        ->and($searched['scope'])->toBe('Filtered')
        ->and($both['value']['value'])->toEqual(10.0)
        ->and($both['scope'])->toBe('Filtered');
});

it('names no scope on the default tab with no search', function () {
    $orders = '/lathe/api/resources/orders/widgets';
    $bare = cardAt($orders, 'revenue');
    $all = cardAt($orders, 'revenue', '&tab=all');

    expect($bare['value']['value'])->toEqual(25.0)
        ->and($bare)->not->toHaveKey('scope')
        ->and($all['value']['value'])->toEqual(25.0)
        ->and($all)->not->toHaveKey('scope');
});

it('names no scope on a card that does not follow the list', function () {
    $card = cardAt('/lathe/api/resources/orders/widgets', 'cancellations', '&tab=pending');

    expect($card['uriKey'])->toBe('cancellations')
        ->and($card)->not->toHaveKey('scope');
});

it('names no scope on the Sales dashboard', function () {
    $card = cardAt('/lathe/api/dashboards/main/widgets', 'revenue', '&tab=pending');

    expect($card['value']['value'])->toEqual(25.0)
        ->and($card)->not->toHaveKey('scope');
});

it('keeps the scope on a response served from the cache', function () {
    $orders = '/lathe/api/resources/orders/widgets';
    cardAt($orders, 'revenue', '&tab=pending');

    // A row the cached figure has not seen, so a fresh answer would read 30.0.
    DB::table('orders')->insert([
        'customer_id' => DB::table('customers')->value('id'), 'number' => 'ORD-1004', 'status' => 'pending', 'total_cents' => 1000,
        'placed_at' => now(), 'created_at' => now(), 'updated_at' => now(),
    ]);
    $cached = cardAt($orders, 'revenue', '&tab=pending');

    expect($cached['value']['value'])->toEqual(20.0)
        ->and($cached['scope'])->toBe('Pending');
});

it('compares the Pending figure with pending orders of the range before', function () {
    foreach ([['ORD-0901', 'pending', 700], ['ORD-0902', 'paid', 300]] as [$number, $status, $cents]) {
        DB::table('orders')->insert([
            'customer_id' => DB::table('customers')->value('id'), 'number' => $number, 'status' => $status, 'total_cents' => $cents,
            'placed_at' => now()->subDays(45), 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    $card = cardAt('/lathe/api/resources/orders/widgets', 'revenue', '&tab=pending');

    expect($card['value']['value'])->toEqual(20.0)
        ->and($card['value']['previous'])->toEqual(7.0)
        ->and($card['scope'])->toBe('Pending');
});

it('applies the list view only to a query over the host model', function () {
    $widget = Revenue::make()
        ->withResourceScope(Order::class, fn (Builder $query) => $query)
        ->withListView(fn (Builder $query) => throw new LogicException('The list view ran on a query over another model.'));

    expect($widget->applyFilters(LatheRequest::create('/lathe/resources/orders?tab=pending'), Customer::query())->count())->toBe(1);
});

it('describes the Orders Revenue card by the orders of its range', function () {
    DB::table('orders')->insert([
        'customer_id' => 1, 'number' => 'ORD-0999', 'status' => 'paid', 'total_cents' => 700,
        'placed_at' => now()->subDays(20), 'created_at' => now(), 'updated_at' => now(),
    ]);
    $card = fn (int $range) => $this->getJson("/lathe/api/resources/orders/widgets/revenue?range={$range}")->assertOk()->json('value.description');

    expect($card(7))->toBe('From 3 orders')
        ->and($card(30))->toBe('From 4 orders');
});

it('draws the Orders Revenue card with its icon', function () {
    $descriptor = collect($this->getJson('/lathe/api/resources/orders/widgets')->assertOk()->json('widgets'))->firstWhere('uriKey', 'revenue');

    expect($descriptor['icon'])->toBe('dollar-sign');
});

it('writes the order count of the Revenue description with thousands separators', function () {
    $rows = collect(range(1, 1000))->map(fn (int $n) => [
        'customer_id' => 1, 'number' => sprintf('ORD-B%04d', $n), 'status' => 'paid', 'total_cents' => 100,
        'placed_at' => now(), 'created_at' => now(), 'updated_at' => now(),
    ]);
    DB::table('orders')->insert($rows->all());

    expect($this->getJson('/lathe/api/resources/orders/widgets/revenue?range=7')->assertOk()->json('value.description'))->toBe('From 1,003 orders');
});
