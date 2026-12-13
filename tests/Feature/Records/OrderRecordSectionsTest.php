<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Testing\LatheTest;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('leaves the Cancellation section and its values off a pending order page', function () {
    $order = Order::where('status', 'pending')->firstOrFail();
    $order->forceFill(['cancellation_reason' => 'Zq7HiddenReason'])->save();

    $page = LatheTest::resource('orders')->show($order->getKey())->assertOk();

    expect(array_column($page->json('props.record.layout'), 'name'))->not->toContain('Cancellation')
        ->and(array_column($page->json('props.record.fields'), 'key'))->not->toContain('cancellation_reason')
        ->and($page->getContent())->not->toContain('Zq7HiddenReason')
        // The edit form keeps the section's fields under their own rules, value and all.
        ->and(array_column(LatheTest::resource('orders')->updateFields($order->getKey())->assertOk()->json('fields'), 'value', 'key'))
        ->toHaveKey('cancelled_at')
        ->toMatchArray(['cancellation_reason' => 'Zq7HiddenReason']);
});

it('shows the Cancellation section with its two fields on a cancelled order page', function () {
    $order = Order::where('status', 'cancelled')->firstOrFail();

    $record = LatheTest::resource('orders')->show($order->getKey())->assertOk()->json('props.record');
    $panel = collect($record['layout'])->firstWhere('name', 'Cancellation');
    $values = array_column($record['fields'], 'value', 'key');

    // A section that fits the record draws as a card of its own; the others fold into Details.
    expect($panel['fields'])->toBe(['cancelled_at', 'cancellation_reason'])
        ->and($panel['ownCard'])->toBeTrue()
        ->and(collect($record['layout'])->firstWhere('name', 'Order')['ownCard'])->toBeFalse()
        ->and($values['cancellation_reason'])->toBe($order->cancellation_reason)
        ->and($values['cancelled_at'])->not->toBeNull();
});

it('names the item count in the Total label on the order page only', function () {
    $order = Order::where('status', 'pending')->firstOrFail();
    DB::table('order_items')->where('order_id', $order->getKey())->delete();
    DB::table('order_items')->insert(array_fill(0, 3, ['order_id' => $order->getKey(), 'product_id' => 1, 'quantity' => 1, 'price_cents' => 100, 'created_at' => now(), 'updated_at' => now()]));

    $fields = LatheTest::resource('orders')->show($order->getKey())->assertOk()->json('props.record.fields');
    $columns = LatheTest::resource('orders')->index()->assertOk()->json('table.columns');

    expect(array_column($fields, 'label', 'key')['total_cents'])->toBe('Total (3 items)')
        ->and(array_column($columns, 'label', 'key')['total_cents'])->toBe('Total');
});
