<?php

use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;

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

    $json = $this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json();

    expect($json['table']['rowKey'])->toBe('customer_id')
        ->and($json['table']['rows'][0]['abilities'])->toBe([])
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
