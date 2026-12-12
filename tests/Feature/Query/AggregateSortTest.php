<?php

namespace Lathe\Tests\Feature\Query;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

/**
 * Customers with the sum of their orders, which the index query adds as an alias.
 */
class SpendingCustomer extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Customer::class)->title('name')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Name')->sortable(),
            Field::number('Spent', 'orders_sum_total_cents')->sortable(),
        ];
    }

    public static function indexQuery(LatheRequest $request, Builder $query): Builder
    {
        return $query->withSum('orders', 'total_cents');
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Lathe::registerResources(SpendingCustomer::class);
    Gate::define('viewLathe', fn (User $user) => $user->email === 'admin@lathephp.com');
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());

    // Sixty customers with no orders: their sums are NULL and tie with each other.
    $now = now();
    DB::table('customers')->insert(array_map(fn (int $i) => [
        'name' => "No orders {$i}", 'email' => "no.orders.{$i}@example.com", 'country' => 'US', 'type' => 'person', 'created_at' => $now, 'updated_at' => $now,
    ], range(1, 60)));
});

/**
 * Every customer's key in the order a sort by the sum should give: no orders counts as the
 * smallest sum, and the key breaks ties in the sort's direction.
 *
 * @return list<int>
 */
function customersBySum(string $direction): array
{
    $sums = DB::table('orders')->groupBy('customer_id')->selectRaw('customer_id, sum(total_cents) as spent')->pluck('spent', 'customer_id')->all();
    $rows = array_map(fn (int $id) => [$id, (int) ($sums[$id] ?? -1)], DB::table('customers')->pluck('id')->map(fn ($id) => (int) $id)->all());
    usort($rows, fn (array $a, array $b) => $direction === 'asc' ? [$a[1], $a[0]] <=> [$b[1], $b[0]] : [$b[1], $b[0]] <=> [$a[1], $a[0]]);

    return array_column($rows, 0);
}

/**
 * @return list<int>
 */
function spendingPage(mixed $test, string $sort, int $page): array
{
    $rows = $test->getJson("/lathe/api/resources/spending-customers?sort={$sort}&per_page=50&page={$page}")->assertOk()->json('table.rows');

    return array_map(intval(...), array_column($rows, 'id'));
}

it('sorts by a sum the index query adds, the biggest first', function () {
    $expected = customersBySum('desc');
    $rows = $this->getJson('/lathe/api/resources/spending-customers?sort=-orders_sum_total_cents&per_page=50')->assertOk()->json('table.rows');

    expect(array_map(intval(...), array_column($rows, 'id')))->toBe(array_slice($expected, 0, 50))
        ->and((int) $rows[0]['cells']['orders_sum_total_cents']['value'])->toBe((int) DB::table('orders')->groupBy('customer_id')->selectRaw('sum(total_cents) as spent')->orderByDesc('spent')->value('spent'));
});

it('puts the customers with no orders last when the biggest come first, and first the other way', function () {
    $last = (int) ceil(count(customersBySum('desc')) / 50);

    expect(spendingPage($this, '-orders_sum_total_cents', $last))->toBe(array_slice(customersBySum('desc'), ($last - 1) * 50, 50))
        ->and(spendingPage($this, 'orders_sum_total_cents', 1))->toBe(array_slice(customersBySum('asc'), 0, 50));
});

it('keeps tied sums in one order across pages, none twice and none missing', function () {
    $tied = DB::table('customers')->where('name', 'like', 'No orders %')->pluck('id')->map(fn ($id) => (int) $id)->all();
    $seen = [...spendingPage($this, 'orders_sum_total_cents', 1), ...array_slice(spendingPage($this, 'orders_sum_total_cents', 2), 0, 10)];

    sort($tied);

    expect($seen)->toBe($tied);
});

it('counts the same rows with the sum sort as without it', function () {
    $total = DB::table('customers')->count();

    $this->getJson('/lathe/api/resources/spending-customers/count')->assertOk()->assertJsonPath('value', $total);
    $this->getJson('/lathe/api/resources/spending-customers/count?sort=-orders_sum_total_cents')->assertOk()->assertJsonPath('value', $total);
});

it('lists the alias among the sort keys and still refuses a key no field declares', function () {
    expect($this->getJson('/lathe/api/resources/spending-customers')->assertOk()->json('table.sortKeys'))->toBe(['name', 'orders_sum_total_cents']);

    $this->getJson('/lathe/api/resources/spending-customers?sort=orders_count')->assertUnprocessable()->assertJsonPath('errors.sort.0', 'sort is invalid');
    $this->getJson('/lathe/api/resources/spending-customers?sort=credit')->assertUnprocessable()->assertJsonPath('errors.sort.0', 'sort is invalid');
});
