<?php

namespace Lathe\Tests\Feature\Workbench;

use Illuminate\Support\Facades\Gate;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\OrderItem;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * A paid order of three lines, one product each.
 */
function orderOfThree(): Order
{
    $order = Order::forceCreate(['customer_id' => Customer::firstOrFail()->id, 'number' => 'ORD-77700001', 'status' => 'paid', 'total_cents' => 9000, 'placed_at' => now()]);

    foreach (Product::orderBy('id')->take(3)->get() as $i => $product) {
        OrderItem::forceCreate(['order_id' => $order->id, 'product_id' => $product->id, 'quantity' => $i + 1, 'price_cents' => 1000]);
    }

    return $order;
}

/**
 * @param  array<string, mixed>  $fields
 * @return array<string, mixed>
 */
function refundItemsBody(Order $order, array $fields): array
{
    return ['action' => 'refund-items', 'selection' => ['mode' => 'ids', 'ids' => [$order->id]], 'fields' => $fields];
}

it('offers exactly the order\'s own items, and as many notes as items', function () {
    $order = orderOfThree();
    $expected = $order->items()->with('product')->orderBy('id')->get()
        ->map(fn (OrderItem $item) => ['value' => (string) $item->id, 'label' => $item->product->name.' ×'.$item->quantity])->all();

    $fields = collect($this->getJson("/lathe/api/resources/orders/actions/refund-items/form?count=1&resourceId={$order->id}")->assertOk()->json('fields'))->keyBy('attribute');

    expect(collect($fields['items']['options'])->map(fn (array $option) => ['value' => $option['value'], 'label' => $option['label']])->all())->toBe($expected)
        ->and($fields['notes']['max'])->toBe(3);
});

it('refuses an item of another order', function () {
    $order = orderOfThree();
    $foreign = OrderItem::where('order_id', '!=', $order->id)->firstOrFail();

    $this->postJson('/lathe/api/resources/orders/action', refundItemsBody($order, ['items' => [(string) $foreign->id], 'notes' => []]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('items.0');
});

it('refuses a fourth note on an order of three items and refunds its own items', function () {
    $order = orderOfThree();
    $own = $order->items()->orderBy('id')->pluck('id')->map(fn (int $id) => (string) $id)->all();

    $this->postJson('/lathe/api/resources/orders/action', refundItemsBody($order, ['items' => $own, 'notes' => ['a', 'b', 'c', 'd']]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('notes');

    $this->postJson('/lathe/api/resources/orders/action', refundItemsBody($order, ['items' => array_slice($own, 0, 2), 'notes' => ['a', 'b', 'c']]))
        ->assertOk()
        ->assertJsonPath('result.message', 'ORD-77700001: 2 items refunded.');
});

it('checks a select-all run that matches one order against that order, as a run by its id', function () {
    $order = orderOfThree();
    $foreign = OrderItem::where('order_id', '!=', $order->id)->firstOrFail();
    $all = fn (array $fields) => ['action' => 'refund-items', 'selection' => ['mode' => 'all', 'q' => $order->number], 'fields' => $fields];
    $own = (string) $order->items()->orderBy('id')->value('id');

    $this->postJson('/lathe/api/resources/orders/action', $all(['items' => [(string) $foreign->id], 'notes' => []]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('items.0');
    $this->postJson('/lathe/api/resources/orders/action', $all(['items' => [$own], 'notes' => ['a', 'b', 'c', 'd']]))
        ->assertUnprocessable()
        ->assertJsonValidationErrors('notes');
});

it("fills the Amount of the Amounts row whose Product changed with that product's price, and only that row's", function () {
    $order = orderOfThree();
    Product::whereKey(3)->update(['price_cents' => 2499]);

    $fields = collect($this->getJson("/lathe/api/resources/orders/actions/refund-items/form?count=1&resourceId={$order->id}")->assertOk()->json('fields'))->keyBy('attribute');

    expect(array_column($fields['amounts']['fields'], 'attribute'))->toBe(['product_id', 'amount'])
        ->and($fields['amounts']['max'])->toBe(3);

    // The body the action modal sends: no selection, so no record reaches the lookup.
    $json = $this->patchJson('/lathe/api/resources/orders/action?action=refund-items&field=', [
        'values' => ['items' => [], 'notes' => [], 'amounts' => [['product_id' => 4, 'amount' => '3.00'], ['product_id' => 3, 'amount' => '']]],
        'dirty' => [], 'fields' => [], 'rows' => [['field' => 'amounts', 'index' => 1, 'fields' => ['amount']]],
    ])->assertOk()->json();

    expect($json['rows'])->toBe(['amounts' => [1 => ['patches' => ['amount' => ['value' => '24.99']], 'changed' => ['amount' => '24.99']]]]);
});
