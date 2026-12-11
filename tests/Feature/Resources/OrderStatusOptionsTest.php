<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Support\Facades\Gate;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * The values of the Status options an Orders row offers.
 *
 * @return list<string>
 */
function statusCellOptions(Order $order): array
{
    $row = test()->getJson("/lathe/api/resources/orders?q={$order->number}")->assertOk()->json('table.rows.0');

    expect($row['id'])->toBe($order->id);

    return array_column($row['cells']['status']['options'], 'value');
}

it("offers each order's Status the statuses its state can move to", function () {
    expect(statusCellOptions(Order::where('status', 'pending')->firstOrFail()))->toBe(['pending', 'paid', 'cancelled'])
        ->and(statusCellOptions(Order::where('status', 'paid')->firstOrFail()))->toBe(['paid', 'shipped', 'cancelled'])
        ->and(statusCellOptions(Order::where('status', 'shipped')->firstOrFail()))->toBe(['shipped']);
});

it('refuses Shipped on a pending order, inline and as a Board move, and keeps it pending', function () {
    $order = Order::where('status', 'pending')->firstOrFail();

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'shipped'])
        ->assertUnprocessable()
        ->assertJsonPath('errors.status.0', 'The selected Status is invalid.');
    // A Board move saves the board field through the same request, from the Board's URL.
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status?layout=board", ['value' => 'shipped'])->assertUnprocessable();

    expect($order->fresh()?->status)->toBe('pending');
});

it("offers a pending order's edit form the same three statuses as its cell", function () {
    $order = Order::where('status', 'pending')->firstOrFail();
    $fields = collect($this->getJson("/lathe/api/resources/orders/{$order->id}/update-fields")->assertOk()->json('fields'))->keyBy('attribute');

    expect(array_column($fields['status']['options'], 'value'))->toBe(['pending', 'paid', 'cancelled']);
});

it('offers New order all four statuses and keeps four Board columns', function () {
    $fields = collect($this->getJson('/lathe/api/resources/orders/creation-fields')->assertOk()->json('fields'))->keyBy('attribute');
    $board = $this->getJson('/lathe/api/resources/orders?layout=board')->assertOk()->json('table.board.field.options');

    expect(array_column($fields['status']['options'], 'value'))->toBe(['pending', 'paid', 'shipped', 'cancelled'])
        ->and(array_column($board, 'value'))->toBe(['pending', 'paid', 'shipped', 'cancelled']);
});
