<?php

namespace Lathe\Tests\Feature\Lenses;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Testing\TestResponse;
use Lathe\ActionEvents\ActionEvent;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Lenses\CustomerTotals;
use Workbench\App\Lathe\Resources\Order as OrderResource;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\App\Policies\CustomerPolicy;

/**
 * Orders' Customer totals renames a customer from its Customer cell, a lens field saved to the
 * record its inlineRecord() closure returns. Every test here runs on the mysql, mariadb and pgsql lanes as well as sqlite.
 */
class EditorRefusedCustomerPolicy extends CustomerPolicy
{
    public function update(User $user, Customer $customer): bool
    {
        return $user->email !== 'editor@lathephp.com';
    }
}

/** Customer totals as it was before its Customer cell saved: no field edits in place. */
class PlainCustomerTotals extends CustomerTotals
{
    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Customer', 'customer_name'),
            Field::number('Orders', 'orders_count')->sortable(),
            Field::currency('Spent', 'spent_cents')->asMinorUnits()->sortable(),
        ];
    }
}

class PlainTotalsOrder extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false);
    }

    public function lenses(LatheRequest $request): array
    {
        return [new PlainCustomerTotals];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->actingAs(User::factory()->create(['email' => 'admin@lathephp.com']));
    $this->ada = totalsCustomer('Ada', [1000, 1000]);
    $this->ben = totalsCustomer('Ben', [500]);
    // A fixed stamp, so a token the test reads is a literal and a save moves it.
    Customer::query()->whereKey($this->ada->id)->update(['updated_at' => '2026-03-01 10:00:00']);
    Carbon::setTestNow('2026-12-11 08:00:00');
});

afterEach(function () {
    Carbon::setTestNow();
});

/**
 * A customer with one order of each amount in cents.
 *
 * @param  list<int>  $cents
 */
function totalsCustomer(string $name, array $cents, string $status = 'paid'): Customer
{
    $customer = Customer::create(['name' => $name, 'email' => strtolower($name).'@example.com']);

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

/** The PATCH a Customer cell of Customer totals sends, as inlineSave builds it. */
function saveCustomerName(int|string $row, mixed $value, array $extra = []): TestResponse
{
    return test()->patchJson("/lathe/api/resources/orders/lenses/customer-totals/{$row}/field/customer_name", ['value' => $value, ...$extra]);
}

it("renames Ada's customer from her row and answers with the row's fresh cells", function () {
    $response = saveCustomerName($this->ada->id, 'Ada King')->assertOk();

    expect(Customer::findOrFail($this->ada->id)->name)->toBe('Ada King')
        ->and($response->json('field'))->toBe('customer_name')
        ->and($response->json('fields.customer_name.value'))->toBe('Ada King')
        ->and((int) $response->json('fields.orders_count.value'))->toBe(2)
        ->and($response->json('updatedAt'))->toBe('2026-12-11T08:00:00.000Z');

    $rows = collect($this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json('table.rows'))->keyBy('id');

    expect($rows[$this->ada->id]['cells']['customer_name']['value'])->toBe('Ada King')
        ->and($rows[$this->ben->id]['cells']['customer_name']['value'])->toBe('Ben');
});

it('answers with the new name when the rename takes the row out of the search', function () {
    // The list's search rides on the URL, as inlineSave sends it.
    $response = $this->patchJson("/lathe/api/resources/orders/lenses/customer-totals/{$this->ada->id}/field/customer_name?q=Ada", ['value' => 'Zed King'])->assertOk();

    expect(Customer::findOrFail($this->ada->id)->name)->toBe('Zed King')
        ->and($response->json('fields.customer_name.value'))->toBe('Zed King')
        ->and((int) $response->json('fields.orders_count.value'))->toBe(2);
});

it('answers 422 to an empty name and keeps the old one', function () {
    saveCustomerName($this->ada->id, '')->assertUnprocessable();

    expect(Customer::findOrFail($this->ada->id)->name)->toBe('Ada');
});

it('marks the Customer column as saving to its own record', function () {
    $columns = collect($this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json('table.columns'))->keyBy('key');

    expect($columns['customer_name']['inline'])->toBeTrue()
        ->and($columns['customer_name']['inlineRecord'])->toBeTrue()
        ->and($columns['orders_count'])->not->toHaveKey('inlineRecord');
});

it("answers 403 and keeps the name when the customer's policy refuses the user an update", function () {
    Gate::policy(Customer::class, EditorRefusedCustomerPolicy::class);
    $this->actingAs(User::factory()->create(['email' => 'editor@lathephp.com']));

    saveCustomerName($this->ada->id, 'Ada King')->assertForbidden();

    expect(Customer::findOrFail($this->ada->id)->name)->toBe('Ada');
});

it('answers 403 and keeps the name for a user who may not list customers', function () {
    // The workbench's Customer policy refuses support viewAny, while Orders lets support in.
    $this->actingAs(User::factory()->create(['email' => 'support@lathephp.com']));

    saveCustomerName($this->ada->id, 'Ada King')->assertForbidden();

    expect(Customer::findOrFail($this->ada->id)->name)->toBe('Ada');
});

it("answers 404 to a row key the lens's query does not return", function () {
    $cy = Customer::create(['name' => 'Cy', 'email' => 'cy@example.com']);

    saveCustomerName($cy->id, 'Cy King')->assertNotFound();

    expect(Customer::findOrFail($cy->id)->name)->toBe('Cy');
});

it("records one update event on Ada's customer and none on an order", function () {
    ActionEvent::query()->delete();

    saveCustomerName($this->ada->id, 'Ada King')->assertOk();

    $events = ActionEvent::query()->where('type', 'update')->get();

    expect($events)->toHaveCount(1)
        ->and($events[0]->actionable_type)->toBe((new Customer)->getMorphClass())
        ->and((string) $events[0]->actionable_id)->toBe((string) $this->ada->id)
        ->and($events[0]->original['name'])->toBe('Ada')
        ->and($events[0]->changes['name'])->toBe('Ada King')
        ->and(ActionEvent::query()->where('actionable_type', (new Order)->getMorphClass())->count())->toBe(0);
});

it("answers 409 to a token that is not the customer's current one", function () {
    $stale = saveCustomerName($this->ada->id, 'Ada King', ['_updated_at' => '2026-01-01T00:00:00.000Z'])->assertStatus(409);

    expect($stale->json('updatedAt'))->toBe('2026-03-01T10:00:00.000Z')
        ->and($stale->json('fields.customer_name.value'))->toBe('Ada')
        ->and(Customer::findOrFail($this->ada->id)->name)->toBe('Ada');

    saveCustomerName($this->ada->id, 'Ada King', ['_updated_at' => '2026-03-01T10:00:00.000Z'])->assertOk();

    expect(Customer::findOrFail($this->ada->id)->name)->toBe('Ada King');
});

it('loads the lens page in as many queries as before its Customer cell saved', function () {
    Lathe::registerResources(PlainTotalsOrder::class);
    totalsCustomer('Cy', [700, 300]);
    totalsCustomer('Dee', [900]);
    $plain = '/lathe/api/resources/'.PlainTotalsOrder::uriKey().'/lenses/'.(new PlainCustomerTotals)->uriKey();

    $count = function (string $url): int {
        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->getJson($url)->assertOk();
        DB::disableQueryLog();

        return count(DB::getQueryLog());
    };
    $before = $count($plain);

    expect($count('/lathe/api/resources/orders/lenses/customer-totals'))->toBe($before);
});

it("saves Pending Orders' Status through the order's own route", function () {
    totalsCustomer('Eve', [1200], 'pending');
    $order = Order::query()->where('status', 'pending')->sole();

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'paid'])->assertOk();

    expect(Order::findOrFail($order->id)->status)->toBe('paid');
});
