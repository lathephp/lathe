<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Testing\TestResponse;
use Lathe\ActionEvents\ActionEvent;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\App\Policies\CustomerPolicy;
use Workbench\Database\Seeders\DemoSeeder;

class RelatedCellOrderPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function update(User $user, Order $order): bool
    {
        return true;
    }

    public function inlineEdit(User $user, Order $order): bool
    {
        return true;
    }
}

class CustomerUpdateRefusedPolicy extends CustomerPolicy
{
    public function update(User $user, Customer $customer): bool
    {
        return false;
    }
}

/** Orders with the customer's email and no Customer column, so nothing else loads the customer. */
class RelatedCellOrder extends Resource
{
    public static ?string $policy = RelatedCellOrderPolicy::class;

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Number'),
            Field::text('Customer email', 'customer.email')->rules('email', 'max:255', 'unique:customers,email,{{resourceId}}')->inline(),
        ];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    // Fixed stamps, so a token the test reads is a literal and a save moves it.
    // The list's first row, as Orders sorts by Placed, newest first.
    $this->order = Order::query()->orderByDesc('placed_at')->firstOrFail();
    Order::query()->whereKey($this->order->id)->update(['updated_at' => '2026-02-01 09:00:00']);
    Customer::query()->whereKey($this->order->customer_id)->update(['updated_at' => '2026-03-01 10:00:00']);
    Carbon::setTestNow('2026-12-11 08:00:00');
});

afterEach(function () {
    Carbon::setTestNow();
});

function saveCustomerEmail(int $order, mixed $value, array $extra = []): TestResponse
{
    return test()->patchJson("/lathe/api/resources/orders/{$order}/field/customer.email", ['value' => $value, ...$extra]);
}

it("saves the order row's customer email to the customer and leaves the order as it was", function () {
    $response = saveCustomerEmail($this->order->id, 'ada@lovelace.dev')->assertOk();

    expect($response->json('field'))->toBe('customer.email')
        ->and(Customer::findOrFail($this->order->customer_id)->email)->toBe('ada@lovelace.dev')
        ->and(Order::findOrFail($this->order->id)->updated_at->format('Y-m-d H:i:s'))->toBe('2026-02-01 09:00:00')
        ->and($response->json('fields')['customer.email']['value'])->toBe('ada@lovelace.dev');
});

it("checks the email under the customer's id, so its own email passes and another's does not", function () {
    $own = Customer::findOrFail($this->order->customer_id)->email;
    $other = Customer::query()->whereKeyNot($this->order->customer_id)->firstOrFail()->email;

    saveCustomerEmail($this->order->id, $own)->assertOk();
    $taken = saveCustomerEmail($this->order->id, $other)->assertUnprocessable();

    expect(array_values($taken->json('errors'))[0][0])->toBe('The customer email has already been taken.')
        ->and(Customer::findOrFail($this->order->customer_id)->email)->toBe($own);
});

it('makes the cell read-only and refuses the save when the customer policy refuses update', function () {
    Lathe::registerResources(RelatedCellOrder::class);
    Gate::policy(Customer::class, CustomerUpdateRefusedPolicy::class);
    $row = $this->getJson('/lathe/api/resources/related-cell-orders')->assertOk()->json('table.rows.0');
    $customer = Order::findOrFail($row['id'])->customer_id;
    $email = Customer::findOrFail($customer)->email;
    $token = Customer::findOrFail($customer)->updated_at?->utc()->format('Y-m-d\TH:i:s.v\Z');

    expect($row['cells']['customer.email'])->toBe(['value' => $email, 'display' => $email, 'updatedAt' => $token, 'readOnly' => true]);

    $this->patchJson("/lathe/api/resources/related-cell-orders/{$row['id']}/field/customer.email", ['value' => 'ada@lovelace.dev'])->assertForbidden();

    expect(Customer::findOrFail($customer)->email)->toBe($email);
});

it('loads the customers of a page of rows in one query, without a Customer column', function () {
    Lathe::registerResources(RelatedCellOrder::class);

    DB::enableQueryLog();
    $this->getJson('/lathe/api/resources/related-cell-orders?per_page=25')->assertOk();
    $customers = collect(DB::getQueryLog())->filter(fn (array $query) => preg_match('/from [`"]?customers[`"]?/', $query['query']) === 1);

    expect($customers)->toHaveCount(1);
});

it('records one update event on the customer with the old and new email, and none on the order', function () {
    ActionEvent::query()->delete();
    $old = Customer::findOrFail($this->order->customer_id)->email;

    saveCustomerEmail($this->order->id, 'ada@lovelace.dev')->assertOk();

    $events = ActionEvent::query()->where('type', 'update')->get();

    expect($events)->toHaveCount(1)
        ->and($events[0]->actionable_type)->toBe((new Customer)->getMorphClass())
        ->and((string) $events[0]->actionable_id)->toBe((string) $this->order->customer_id)
        ->and($events[0]->original['email'])->toBe($old)
        ->and($events[0]->changes['email'])->toBe('ada@lovelace.dev')
        ->and(ActionEvent::query()->where('actionable_type', (new Order)->getMorphClass())->count())->toBe(0);
});

it("answers 409 to a token that is not the customer's current one", function () {
    $stale = saveCustomerEmail($this->order->id, 'ada@lovelace.dev', ['_updated_at' => '2026-01-01T00:00:00.000Z'])->assertStatus(409);

    expect($stale->json('updatedAt'))->toBe('2026-03-01T10:00:00.000Z');

    // The order's own token is a different record's.
    saveCustomerEmail($this->order->id, 'ada@lovelace.dev', ['_updated_at' => '2026-02-01T09:00:00.000Z'])->assertStatus(409);

    saveCustomerEmail($this->order->id, 'ada@lovelace.dev', ['_updated_at' => '2026-03-01T10:00:00.000Z'])->assertOk();
    expect(Customer::findOrFail($this->order->customer_id)->email)->toBe('ada@lovelace.dev');
});

it('answers 422 on a row whose customer is gone and creates no customer', function () {
    // PostgreSQL keeps checking a foreign key that withoutForeignKeyConstraints() only defers, so the key goes.
    Schema::table('orders', fn (Blueprint $table) => $table->dropForeign(['customer_id']));
    Customer::query()->whereKey($this->order->customer_id)->delete();
    $customers = Customer::query()->count();

    saveCustomerEmail($this->order->id, 'ada@lovelace.dev')->assertUnprocessable();

    expect(Customer::query()->count())->toBe($customers);
});

it("sends the customer's token in the cell and the order's token as the reply's", function () {
    $rows = collect($this->getJson('/lathe/api/resources/orders?per_page=100')->assertOk()->json('table.rows'))->keyBy('id');

    expect($rows[$this->order->id]['cells']['customer.email']['updatedAt'])->toBe('2026-03-01T10:00:00.000Z')
        ->and($rows[$this->order->id]['cells']['customer.email'])->not->toHaveKey('readOnly');

    $saved = saveCustomerEmail($this->order->id, 'ada@lovelace.dev')->assertOk();

    expect($saved->json('updatedAt'))->toBe('2026-02-01T09:00:00.000Z')
        ->and($saved->json('fields')['customer.email']['updatedAt'])->toBe('2026-12-11T08:00:00.000Z');
});

it('cuts a long customer email on the Orders list and keeps the whole address to edit', function () {
    Customer::query()->whereKey($this->order->customer_id)->update(['email' => 'a.long.address.for.the.list@example.org']);

    $row = collect($this->getJson('/lathe/api/resources/orders?q='.$this->order->number)->assertOk()->json('table.rows'))->firstWhere('id', $this->order->id);

    expect($row['cells']['customer.email'])->toMatchArray(['value' => 'a.long.address.for.the.list@example.org', 'limit' => 24]);
});
