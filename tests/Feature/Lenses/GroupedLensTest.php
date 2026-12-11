<?php

use Illuminate\Support\Facades\DB;
use Lathe\Http\Middleware\HandleInertiaRequests;
use Lathe\Lathe;
use Lathe\Query\CountStrategy;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Resources\Order as OrderResource;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;

class ExactCountOrder extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false)->countStrategy(CountStrategy::Exact);
    }
}

class EstimatedCountOrder extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false)->countStrategy(CountStrategy::Estimated);
    }
}

/**
 * Orders' Customer totals: one row per customer, grouped by customer_id, which it names as rowKey().
 * Every test here runs on the mysql, mariadb and pgsql lanes as well as sqlite.
 */
beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->actingAs(User::factory()->create(['email' => 'admin@lathephp.com']));
});

/**
 * A customer with one order of each amount in cents.
 *
 * @param  list<int>  $cents
 */
function customerWithOrders(string $name, array $cents, string $status = 'paid'): Customer
{
    $customer = Customer::create(['name' => $name, 'email' => str_replace(' ', '.', strtolower($name)).'@example.com']);

    foreach ($cents as $total) {
        Order::create([
            'customer_id' => $customer->id,
            'number' => 'ORD-'.Order::count() + 1001,
            'status' => $status,
            'total_cents' => $total,
            'placed_at' => now(),
        ]);
    }

    return $customer;
}

it('sorts by Spent both ways', function (string $sort, array $names) {
    customerWithOrders('Ada', [1000, 1000]);
    customerWithOrders('Ben', [500]);
    customerWithOrders('Cy', [1000, 1000, 1000, 1500]);

    $rows = $this->getJson("/lathe/api/resources/orders/lenses/customer-totals?sort={$sort}")->assertOk()->json('table.rows');

    expect(array_map(fn (array $row) => $row['cells']['customer_name']['value'], $rows))->toBe($names);
})->with([
    'ascending' => ['spent_cents', ['Ben', 'Ada', 'Cy']],
    'descending' => ['-spent_cents', ['Cy', 'Ada', 'Ben']],
]);

it('keys each row by its customer and counts its orders', function () {
    $ada = customerWithOrders('Ada', [1000, 1000]);
    $ben = customerWithOrders('Ben', [500]);
    $cy = customerWithOrders('Cy', [1000, 1000, 1000, 1500]);

    $rows = $this->getJson('/lathe/api/resources/orders/lenses/customer-totals?sort=spent_cents')->assertOk()->json('table.rows');

    expect(array_map(fn (array $row) => (int) $row['id'], $rows))->toBe([$ben->id, $ada->id, $cy->id])
        ->and(array_map(fn (array $row) => (int) $row['cells']['orders_count']['value'], $rows))->toBe([1, 2, 4]);
});

it('breaks a tie on Spent by the row key in the sort direction, one row per page', function (string $sort, string $direction) {
    config()->set('lathe.pagination.per_page_options', [1, 25]);
    $first = customerWithOrders('Ada', [2000]);
    $second = customerWithOrders('Ben', [2000]);
    customerWithOrders('Cy', [500]);
    $tied = $direction === 'asc' ? [$first->id, $second->id] : [$second->id, $first->id];

    $pages = array_map(
        fn (int $page) => $this->getJson("/lathe/api/resources/orders/lenses/customer-totals?sort={$sort}&per_page=1&page={$page}")->assertOk()->json('table.rows.*.id'),
        [1, 2, 3],
    );
    $ids = array_map('intval', array_merge(...$pages));

    expect($ids)->toHaveCount(3)->toEqual(array_values(array_unique($ids)))
        ->and($direction === 'asc' ? array_slice($ids, 1) : array_slice($ids, 0, 2))->toBe($tied);
})->with([
    'ascending' => ['spent_cents', 'asc'],
    'descending' => ['-spent_cents', 'desc'],
]);

it('opens no record from a grouped row', function () {
    customerWithOrders('Ada', [1000]);

    $response = $this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk();
    $json = $response->json();

    // An empty map, as the frontend reads a row's abilities by name, never an empty list.
    expect($json['table']['rowKey'])->toBe('customer_id')
        ->and($response->getContent())->toContain('"abilities":{}')
        ->and($json['resource']['definition']['clickAction'])->toBe('ignore')
        ->and($json['table']['previewOpen'])->toBeFalse()
        ->and($json['table'])->not->toHaveKey('phoneCard');
});

it('leaves a lens of records opening its records', function () {
    customerWithOrders('Ada', [1000], 'pending');

    $json = $this->getJson('/lathe/api/resources/orders/lenses/pending-orders')->assertOk()->json();

    expect($json['table']['rowKey'])->toBe('id')
        ->and($json['table']['rows'][0]['abilities']['view'])->toBeTrue()
        ->and($json['resource']['definition']['clickAction'])->toBe('detail')
        ->and($json['table'])->toHaveKey('phoneCard');
});

it('counts the groups, not the orders of the first group', function (string $resource) {
    Lathe::registerResources(ExactCountOrder::class, EstimatedCountOrder::class);
    customerWithOrders('Ada', [1000, 1000]);
    customerWithOrders('Ben', [500]);
    customerWithOrders('Cy', [1000, 1000, 1000, 1500]);

    $count = $this->getJson("/lathe/api/resources/{$resource}/lenses/customer-totals/count")->assertOk()->json();

    expect($count['value'])->toBe(3)
        ->and($count['capped'])->toBeFalse()
        ->and($count['estimated'])->toBeFalse();
})->with([
    'exact' => ['exact-count-orders'],
    'capped' => ['orders'],
    'estimated' => ['estimated-count-orders'],
]);

it('caps the count of a lens with more groups than the cap', function () {
    $now = now();

    foreach (array_chunk(range(1, 10001), 1000) as $ids) {
        DB::table('customers')->insert(array_map(fn (int $id) => ['id' => $id, 'name' => "Customer {$id}", 'email' => "c{$id}@example.com", 'created_at' => $now, 'updated_at' => $now], $ids));
        DB::table('orders')->insert(array_map(fn (int $id) => ['customer_id' => $id, 'number' => "ORD-{$id}", 'status' => 'paid', 'total_cents' => 100, 'placed_at' => $now, 'created_at' => $now, 'updated_at' => $now], $ids));
    }

    expect($this->getJson('/lathe/api/resources/orders/lenses/customer-totals/count')->assertOk()->json())
        ->toMatchArray(['value' => 10000, 'capped' => true]);
});

it("totals only the active tab's orders, applied before the grouping", function () {
    $ada = customerWithOrders('Ada', [1000, 1000], 'pending');
    Order::create(['customer_id' => $ada->id, 'number' => 'ORD-9001', 'status' => 'paid', 'total_cents' => 500, 'placed_at' => now()]);

    $json = $this->getJson('/lathe/api/resources/orders/lenses/customer-totals?tab=pending')->assertOk()->json();

    expect($json['table']['rows'][0]['cells']['orders_count']['value'])->toEqual(2)
        ->and($json['table']['rows'][0]['cells']['spent_cents']['value'])->toEqual('20.00')
        ->and($json['tabs']['active'])->toBe('pending');
});

it('leaves a lens of records outside the tabs', function () {
    customerWithOrders('Ada', [1000], 'pending');

    expect($this->getJson('/lathe/api/resources/orders/lenses/pending-orders?tab=paid')->assertOk()->json('tabs.active'))->toBeNull();
});

it('offers no Group control on a grouped lens and refuses ?group=', function () {
    customerWithOrders('Ada', [1000]);

    expect($this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json('groups.available'))->toBe([]);

    $this->getJson('/lathe/api/resources/orders/lenses/customer-totals?group=status')->assertStatus(422);
    $this->get('/lathe/resources/orders/lens/customer-totals?group=status')->assertStatus(422);
    $this->getJson('/lathe/api/resources/orders/lenses/pending-orders?group=status')->assertOk();
});

it('marks a grouped lens in the lens list', function () {
    expect($this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json('lenses'))
        ->toBe([['uriKey' => 'pending-orders', 'name' => 'Pending Orders'], ['uriKey' => 'customer-totals', 'name' => 'Customer Totals', 'grouped' => true]]);
});

it("counts no tabs for a grouped lens, whose rows are not the tabs' records", function () {
    $props = $this->get('/lathe/resources/orders/lens/customer-totals', [
        'X-Inertia' => 'true',
        'X-Inertia-Partial-Component' => 'Resources/Index',
        'X-Inertia-Partial-Data' => 'tabCounts',
        'X-Inertia-Version' => (string) app(HandleInertiaRequests::class)->version(request()),
    ])->assertOk()->json('props');

    expect($props)->not->toHaveKey('tabCounts');
});

it("sends the lens's own search placeholder, which names what it searches", function () {
    expect($this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json('resource.searchPlaceholder'))->toBe('Search customers')
        ->and($this->getJson('/lathe/api/resources/orders/lenses/pending-orders')->assertOk()->json('resource'))->not->toHaveKey('searchPlaceholder');
});
