<?php

namespace Lathe\Tests\Feature\Lenses\Grouped;

use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;
use Lathe\ActionEvents\ActionEvent;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Lathe\Actions\Export\Export;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Lenses\CustomerTotals;
use Workbench\App\Lathe\Lenses\PendingOrders;
use Workbench\App\Lathe\Resources\Order as OrderResource;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;

/** Keeps the attributes of each row the grouped action was handed. */
class CollectGroupedRows extends Action
{
    /** @var list<array<string, mixed>> */
    public static array $rows = [];

    public function uriKey(): string
    {
        return 'collect-rows';
    }

    public function handle(ActionFields $fields, Collection $models): ActionResult
    {
        foreach ($models as $model) {
            self::$rows[] = $model->getAttributes();
        }

        return ActionResult::message('Collected.');
    }
}

class QueuedCollectGroupedRows extends CollectGroupedRows implements ShouldQueue
{
    public function uriKey(): string
    {
        return 'queued-collect-rows';
    }
}

/** Customer totals offering the test actions, which run on its groups. */
class CollectingCustomerTotals extends CustomerTotals
{
    public function uriKey(): string
    {
        return 'customer-totals';
    }

    public function actions(LatheRequest $request): array
    {
        return [new CollectGroupedRows, new QueuedCollectGroupedRows];
    }
}

/** Orders with Customer totals offering the test actions. */
class GroupedActionOrders extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false);
    }

    public function lenses(LatheRequest $request): array
    {
        return [new PendingOrders, new CollectingCustomerTotals];
    }
}

/**
 * Orders' Customer totals: one row per customer, grouped by customer_id, which it names as rowKey().
 * Every test here runs on the mysql, mariadb and pgsql lanes as well as sqlite.
 */
beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    Storage::fake('local');
    CollectGroupedRows::$rows = [];
    Lathe::registerResources(GroupedActionOrders::class);
    $this->actingAs(User::factory()->create(['email' => 'admin@lathephp.com']));
});

/**
 * A customer with one order of each amount in cents.
 *
 * @param  list<int>  $cents
 */
function groupedCustomer(string $name, array $cents, string $status = 'paid'): Customer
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

/**
 * The rows of the CSV a lens export of Customer totals wrote, header first.
 *
 * @param  array<string, mixed>  $selection
 * @return list<list<string|null>>
 */
function exportedTotals(mixed $test, array $selection): array
{
    $test->postJson('/lathe/api/resources/orders/lenses/customer-totals/action', ['action' => 'export', 'selection' => $selection, 'fields' => ['filename' => 'totals']])
        ->assertOk()
        ->assertJsonPath('result.effect.type', 'download');

    $content = (string) Storage::disk('local')->get((string) Export::latest('id')->firstOrFail()->file_name);
    $content = str_starts_with($content, "\xEF\xBB\xBF") ? substr($content, 3) : $content;

    return array_map(fn (string $line) => str_getcsv($line, ',', '"', ''), explode("\n", trim($content)));
}

it('exports the 2 ticked customers with their names, order counts and spent amounts', function () {
    $ada = groupedCustomer('Ada', [1000, 1000]);
    groupedCustomer('Ben', [500]);
    $cy = groupedCustomer('Cy', [1000, 1000, 1000, 1500]);

    expect(exportedTotals($this, ['mode' => 'ids', 'ids' => [$cy->id, $ada->id]]))->toBe([
        ['Customer', 'Orders', 'Spent'],
        ['Ada', '2', '20.00'],
        ['Cy', '4', '45.00'],
    ]);
});

it('exports every customer once on Select all matching, chunk by chunk of customer_id', function (array $names) {
    config(['lathe.exports.chunk_size' => 2]);

    foreach ($names as $index => $name) {
        groupedCustomer($name, array_fill(0, $index + 1, 100));
    }

    $rows = exportedTotals($this, ['mode' => 'all']);

    expect(array_column(array_slice($rows, 1), 0))->toBe($names)
        ->and(array_column(array_slice($rows, 1), 1))->toBe(array_map(strval(...), range(1, count($names))));
})->with([
    '3 customers' => [['Ada', 'Ben', 'Cy']],
    '5 customers' => [['Ada', 'Ben', 'Cy', 'Dee', 'Eve']],
]);

it('leaves the excluded customer out of Select all matching', function () {
    groupedCustomer('Ada', [1000]);
    $ben = groupedCustomer('Ben', [500]);
    groupedCustomer('Cy', [700]);

    expect(array_column(exportedTotals($this, ['mode' => 'all', 'exclusions' => [$ben->id]]), 0))->toBe(['Customer', 'Ada', 'Cy']);
});

it('hands an action on 2 ticked rows those 2 rows with customer_id, orders_count and spent_cents', function (string $action) {
    $ada = groupedCustomer('Ada', [1000, 1000]);
    groupedCustomer('Ben', [500]);
    $cy = groupedCustomer('Cy', [1000, 1000, 1000, 1500]);

    $this->postJson('/lathe/api/resources/grouped-action-orders/lenses/customer-totals/action', ['action' => $action, 'selection' => ['mode' => 'ids', 'ids' => [$ada->id, $cy->id]], 'fields' => []])
        ->assertOk();

    $rows = array_map(fn (array $row) => [
        'customer_id' => (int) $row['customer_id'],
        'orders_count' => (int) $row['orders_count'],
        'spent_cents' => (int) $row['spent_cents'],
    ], CollectGroupedRows::$rows);
    usort($rows, fn (array $a, array $b) => $a['customer_id'] <=> $b['customer_id']);

    expect($rows)->toBe([
        ['customer_id' => $ada->id, 'orders_count' => 2, 'spent_cents' => 2000],
        ['customer_id' => $cy->id, 'orders_count' => 4, 'spent_cents' => 4500],
    ]);
})->with(['in the request' => 'collect-rows', 'on the queue' => 'queued-collect-rows']);

it('refuses to delete, force delete or restore grouped rows', function (string $method, string $path) {
    $ada = groupedCustomer('Ada', [1000, 1000]);

    $this->json($method, "/lathe/api/resources/orders/lenses/customer-totals/{$path}", ['selection' => ['mode' => 'ids', 'ids' => [$ada->id]]])
        ->assertUnprocessable();

    expect(Order::count())->toBe(2);
})->with([
    'delete' => ['DELETE', 'batch'],
    'force delete' => ['DELETE', 'batch/force'],
    'restore' => ['PUT', 'batch/restore'],
]);

it('still deletes the ticked rows of a lens of records', function () {
    groupedCustomer('Ada', [1000, 2000], 'pending');
    $kept = Order::query()->orderBy('id')->firstOrFail();
    $deleted = Order::query()->orderByDesc('id')->firstOrFail();

    $this->deleteJson('/lathe/api/resources/orders/lenses/pending-orders/batch', ['selection' => ['mode' => 'ids', 'ids' => [$deleted->id]]])
        ->assertOk()
        ->assertJsonPath('deleted', 1);

    expect(Order::pluck('id')->all())->toBe([$kept->id]);
});

it('offers only Export on Customer totals, in the menu and on each row', function () {
    groupedCustomer('Ada', [1000]);

    $menu = $this->getJson('/lathe/api/resources/orders/lenses/customer-totals/actions?display=index')->assertOk()->json('actions');
    $table = $this->getJson('/lathe/api/resources/orders/lenses/customer-totals')->assertOk()->json('table');

    // Export runs on ticked rows only, so a row draws no menu for it.
    expect(array_column($menu, 'uriKey'))->toBe(['export'])
        ->and($table['rows'][0]['actions'] ?? [])->toBe(['export'])
        ->and($table['rowMenuActions'])->toBe([]);
});

it("names Hold order among the actions an Orders row's menu shows", function () {
    groupedCustomer('Ada', [1000], 'pending');

    expect($this->getJson('/lathe/api/resources/orders')->assertOk()->json('table.rowMenuActions'))->toContain('hold-order')
        ->not->toContain('export');
});

it('keeps every Orders action on Pending Orders', function () {
    $menu = $this->getJson('/lathe/api/resources/orders/lenses/pending-orders/actions?display=index')->assertOk()->json('actions');

    expect(array_column($menu, 'uriKey'))->toContain('mark-paid', 'refund', 'export');
});

it("answers 404 to an Orders action run on Customer totals' groups and changes no order", function (string $url, array $selection) {
    $ada = groupedCustomer('Ada', [1000, 1000], 'pending');

    $this->postJson($url, ['action' => 'mark-paid', 'selection' => ['mode' => 'ids', 'ids' => [$ada->id]] + $selection, 'fields' => []])
        ->assertNotFound();

    expect(Order::pluck('status')->unique()->all())->toBe(['pending'])
        ->and(ActionEvent::count())->toBe(0);
})->with([
    'the lens route' => ['/lathe/api/resources/orders/lenses/customer-totals/action', []],
    'the Resource route' => ['/lathe/api/resources/orders/action', ['lens' => 'customer-totals']],
]);
