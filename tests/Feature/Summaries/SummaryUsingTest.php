<?php

use Illuminate\Support\Facades\DB;
use Lathe\Http\Middleware\HandleInertiaRequests;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;

/**
 * Orders' Customer totals lens: a Spent summary built with Summary::using() totals every group.
 * Every test here runs on the mysql, mariadb and pgsql lanes as well as sqlite.
 */
beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->actingAs(User::factory()->create(['email' => 'admin@lathephp.com']));
});

/**
 * The summaries prop of the Customer totals page, loaded the way the deferred counts visit loads it.
 *
 * @return array<string, mixed>|null
 */
function customerTotalsSummaries(string $query = ''): ?array
{
    return test()->get('/lathe/resources/orders/lens/customer-totals?'.$query, [
        'X-Inertia' => 'true',
        'X-Inertia-Partial-Component' => 'Resources/Index',
        'X-Inertia-Partial-Data' => 'summaries',
        'X-Inertia-Version' => (string) app(HandleInertiaRequests::class)->version(request()),
    ])->assertOk()->json('props.summaries');
}

function spender(string $name, int $cents, string $status = 'paid'): void
{
    $customer = Customer::create(['name' => $name, 'email' => strtolower($name).'@example.com']);

    Order::create(['customer_id' => $customer->id, 'number' => 'ORD-'.(Order::count() + 1001), 'status' => $status, 'total_cents' => $cents, 'placed_at' => now()]);
}

it('totals the Spent of every customer the lens lists', function () {
    spender('Ada', 2000);
    spender('Ben', 500);
    spender('Cy', 4500);

    $summaries = customerTotalsSummaries();

    expect($summaries['allRecords']['spent_cents'])->toBe([['label' => 'Spent', 'value' => '$70.00']])
        ->and($summaries['message'])->toBeNull();
});

it('totals only the customers the search finds', function () {
    spender('Ada', 2000);
    spender('Ben', 500);

    expect(customerTotalsSummaries('q=Ada')['allRecords']['spent_cents'])->toBe([['label' => 'Spent', 'value' => '$20.00']]);
});

it('totals only the active tab', function () {
    spender('Ada', 2000, 'pending');
    spender('Ben', 500);

    expect(customerTotalsSummaries('tab=pending')['allRecords']['spent_cents'])->toBe([['label' => 'Spent', 'value' => '$20.00']]);
});

it('totals the page above the cap, with the usual message', function () {
    $now = now();

    foreach (array_chunk(range(1, 10001), 1000) as $ids) {
        DB::table('customers')->insert(array_map(fn (int $id) => ['id' => $id, 'name' => "Customer {$id}", 'email' => "c{$id}@example.com", 'created_at' => $now, 'updated_at' => $now], $ids));
        DB::table('orders')->insert(array_map(fn (int $id) => ['customer_id' => $id, 'number' => "ORD-{$id}", 'status' => 'paid', 'total_cents' => 100, 'placed_at' => $now, 'created_at' => $now, 'updated_at' => $now], $ids));
    }

    $summaries = customerTotalsSummaries();

    expect($summaries['allRecords'])->toBeNull()
        ->and($summaries['message'])->toBe('Narrow the filters to total all rows')
        ->and($summaries['page']['spent_cents'])->toBe([['label' => 'Spent', 'value' => '$25.00']]);
});
