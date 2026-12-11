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

it('applies the list view only to a query over the host model', function () {
    $widget = Revenue::make()
        ->withResourceScope(Order::class, fn (Builder $query) => $query)
        ->withListView(fn (Builder $query) => throw new LogicException('The list view ran on a query over another model.'));

    expect($widget->applyFilters(LatheRequest::create('/lathe/resources/orders?tab=pending'), Customer::query())->count())->toBe(1);
});
