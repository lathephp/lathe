<?php

namespace Lathe\Tests\Feature\Field\RowDependency;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Illuminate\Testing\TestResponse;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Lathe\Field\Field;
use Lathe\Field\FieldPatch;
use Lathe\Field\FormData;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Testing\LatheTest;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

/** The sub-fields of a row: Price follows Product, Total follows Price, and a ping-pong cycle. */
function lines(): array
{
    $chain = [];

    foreach (range(1, 7) as $step) {
        $chain[] = Field::text("Step {$step}", "step_{$step}")->dependsOn('step_'.($step - 1), fn (FieldPatch $field, FormData $row) => $field->setValue($row->get('step_'.($step - 1)).'+'));
    }

    return [
        Field::text('Product', 'product_id'),
        Field::text('Quantity', 'quantity'),
        Field::text('Price', 'price')->dependsOn('product_id', fn (FieldPatch $field, FormData $row) => $field->setValue('p'.$row->get('product_id'))),
        Field::text('Total', 'total')->dependsOn('price', fn (FieldPatch $field, FormData $row) => $field->setValue($row->get('price').'x'.$row->get('quantity'))),
        Field::text('Seen', 'seen')->dependsOn('quantity', fn (FieldPatch $field, FormData $row) => $field->setValue(['all' => $row->all(), 'lines' => $row->has('lines')])),
        Field::text('Ping', 'ping')->dependsOn('pong', fn (FieldPatch $field) => $field->setValue('ping')),
        Field::text('Pong', 'pong')->dependsOn('ping', fn (FieldPatch $field) => $field->setValue('pong')),
        Field::text('Plain', 'plain'),
        ...$chain,
    ];
}

class RowOrders extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Name'),
            Field::text('Note')->dependsOn('name', fn (FieldPatch $field, FormData $data) => $field->setValue('noted '.$data->get('name'))),
            Field::repeater('Lines', 'lines')->fields(lines()),
        ];
    }

    public function actions(LatheRequest $request): array
    {
        return [PriceLines::make()];
    }
}

class PriceLines extends Action
{
    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Reason'),
            Field::repeater('Lines', 'lines')->fields(lines()),
        ];
    }

    public function handle(ActionFields $fields, Collection $models): ActionResult
    {
        return ActionResult::message('Priced.');
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    Lathe::registerResources(RowOrders::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

function rowLookup(array $body, string $resource = 'row-orders'): TestResponse
{
    return test()->postJson("/lathe/api/resources/{$resource}/field-dependencies", ['context' => 'create', 'values' => [], 'dirty' => [], 'fields' => [], ...$body]);
}

it("fills the Price of the row whose Product changed on the Orders form, and only that row's", function () {
    Product::whereKey(3)->update(['price_cents' => 2499]);
    Product::whereKey(4)->update(['price_cents' => 1000]);
    $values = ['items' => [['product_id' => 4, 'quantity' => 1, 'price_cents' => ''], ['product_id' => 3, 'quantity' => 2, 'price_cents' => '']]];

    $rows = rowLookup(['rows' => [['field' => 'items', 'index' => 1, 'fields' => ['price_cents']]], 'values' => $values], 'orders')->assertOk()->json('rows');

    expect($rows)->toBe(['items' => [1 => ['patches' => ['price_cents' => ['value' => '24.99']], 'changed' => ['price_cents' => '24.99']]]]);
});

it('answers a lookup without rows exactly as before', function () {
    $content = rowLookup(['fields' => ['note'], 'values' => ['name' => 'Ann']])->assertOk()->getContent();

    expect($content)->toBe('{"patches":{"note":{"value":"noted Ann"}},"changed":{"note":"noted Ann"}}');
});

it('never overwrites a Price the user typed in one row while it fills another', function () {
    $values = ['lines' => [['product_id' => 5, 'price' => ''], ['product_id' => 6, 'price' => '9.00']]];
    $both = [['field' => 'lines', 'index' => 0, 'fields' => ['price']], ['field' => 'lines', 'index' => 1, 'fields' => ['price']]];

    $rows = rowLookup(['rows' => $both, 'values' => $values, 'dirty' => ['lines.1.price']])->assertOk()->json('rows.lines');

    expect($rows[0]['changed'])->toBe(['price' => 'p5', 'total' => 'p5x'])
        ->and($rows[1])->toBe(['patches' => ['price' => []], 'changed' => []]);
});

it("gives the callback its own row's values and none of a sibling row's", function () {
    $values = ['name' => 'Ann', 'lines' => [['product_id' => 5, 'quantity' => 1], ['product_id' => 6, 'quantity' => 3]]];

    $seen = rowLookup(['rows' => [['field' => 'lines', 'index' => 1, 'fields' => ['seen']]], 'values' => $values])->assertOk()->json('rows.lines.1.changed.seen');

    expect($seen)->toBe(['all' => ['product_id' => 6, 'quantity' => 3], 'lines' => false]);
});

it('cascades inside a row at most 5 rounds deep and stops a cycle at its first repeat', function () {
    $values = ['lines' => [['product_id' => 7, 'quantity' => 2, 'step_0' => 'a']]];

    $price = rowLookup(['rows' => [['field' => 'lines', 'index' => 0, 'fields' => ['price']]], 'values' => $values])->json('rows.lines.0.changed');
    $chain = rowLookup(['rows' => [['field' => 'lines', 'index' => 0, 'fields' => ['step_1']]], 'values' => $values])->json('rows.lines.0.changed');
    $cycle = rowLookup(['rows' => [['field' => 'lines', 'index' => 0, 'fields' => ['ping']]], 'values' => $values])->json('rows.lines.0.changed');

    expect($price)->toBe(['price' => 'p7', 'total' => 'p7x2'])
        ->and(array_keys($chain))->toBe(['step_1', 'step_2', 'step_3', 'step_4', 'step_5'])
        ->and($chain['step_5'])->toBe('a+++++')
        ->and($cycle)->toBe(['ping' => 'ping', 'pong' => 'pong']);
});

it("answers a row of an action form's repeater through PATCH /action", function () {
    $values = ['reason' => '', 'lines' => [['product_id' => 5, 'price' => ''], ['product_id' => 6, 'price' => '']]];

    $json = $this->patchJson('/lathe/api/resources/row-orders/action?action=price-lines&field=', [
        'values' => $values, 'dirty' => [], 'fields' => [], 'rows' => [['field' => 'lines', 'index' => 1, 'fields' => ['price']]],
    ])->assertOk()->json();

    expect($json['rows'])->toBe(['lines' => [1 => ['patches' => ['price' => ['value' => 'p6'], 'total' => ['value' => 'p6x']], 'changed' => ['price' => 'p6', 'total' => 'p6x']]]])
        ->and($json['changed'])->toBe([]);
});

it('answers an unknown repeater, a missing row or a sub-field without dependencies with no rows', function (array $entry) {
    $values = ['name' => 'Ann', 'lines' => [['product_id' => 5]]];

    expect(rowLookup(['rows' => [$entry], 'values' => $values])->assertOk()->json('rows'))->toBe([]);
})->with([
    'unknown repeater' => [['field' => 'nope', 'index' => 0, 'fields' => ['price']]],
    'a field that is no repeater' => [['field' => 'name', 'index' => 0, 'fields' => ['price']]],
    'index past the rows' => [['field' => 'lines', 'index' => 4, 'fields' => ['price']]],
    'sub-field without dependencies' => [['field' => 'lines', 'index' => 0, 'fields' => ['plain', 'nope']]],
]);

it('refuses more than 20 rows', function () {
    rowLookup(['rows' => array_fill(0, 21, ['field' => 'lines', 'index' => 0, 'fields' => ['price']])])->assertUnprocessable()->assertJsonValidationErrors(['rows']);
});

it('lists Product before a Price that follows it in the Orders items, and saves the product of each new row', function () {
    $items = collect(LatheTest::resource('orders')->creationFields()->assertOk()->json('fields'))->firstWhere('key', 'items');
    $customer = Customer::query()->orderBy('id')->firstOrFail();

    LatheTest::resource('orders')->store([
        'number' => 'ROW-0001', 'status' => 'pending', 'placed_at' => '2026-05-01 10:00:00', 'total_cents' => 3000, 'customer' => ['value' => $customer->id],
        'items' => [['product_id' => 3, 'quantity' => 1, 'price_cents' => '10.00'], ['product_id' => 4, 'quantity' => 2, 'price_cents' => '10.00']],
    ])->assertCreated();

    expect(array_column($items['fields'], 'key'))->toBe(['product_id', 'quantity', 'price_cents'])
        ->and($items['fields'][2]['dependsOn'])->toBe(['product_id'])
        ->and(Order::where('number', 'ROW-0001')->firstOrFail()->items()->orderBy('id')->pluck('product_id')->all())->toBe([3, 4]);
});

it("loads an order's items with their products and updates it", function () {
    $order = Order::findOrFail(12);
    $values = array_column(LatheTest::resource('orders')->updateFields(12)->assertOk()->json('fields'), 'value', 'key');

    expect(array_column($values['items'], 'product_id'))->toBe($order->items()->orderBy('id')->pluck('product_id')->all());

    LatheTest::resource('orders')->update(12, $values)->assertOk();
});
