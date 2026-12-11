<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Lathe;
use Workbench\App\Models\Order;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('lets date and date-time fields go inline and still refuses a textarea', function () {
    expect(Field::date('Released')->inline()->isInlineEditable())->toBeTrue()
        ->and(Field::dateTime('Placed')->inline()->isInlineEditable())->toBeTrue()
        ->and(fn () => Field::textarea('Notes')->inline())->toThrow(LogicException::class, 'Notes');
});

it('saves a picked day in a Released cell and clears it to null', function () {
    $product = Product::query()->firstOrFail();

    $this->patchJson("/lathe/api/resources/products/{$product->id}/field/released_on", ['value' => '2026-03-08'])
        ->assertOk()
        ->assertJsonPath('fields.released_on.value', '2026-03-08');

    expect($product->fresh()?->released_on?->format('Y-m-d'))->toBe('2026-03-08');

    $this->patchJson("/lathe/api/resources/products/{$product->id}/field/released_on", ['value' => null])->assertOk();

    expect($product->fresh()?->released_on)->toBeNull();
});

it('refuses to clear the required Placed cell', function () {
    $order = Order::query()->firstOrFail();
    $placed = $order->placed_at->toIso8601String();

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/placed_at", ['value' => null])->assertUnprocessable();

    expect($order->fresh()?->placed_at->toIso8601String())->toBe($placed);
});

it('reads a Placed cell in the user\'s zone and saves a picked day at the same time of day there', function () {
    Lathe::userTimezone(fn (Request $request) => 'Asia/Dhaka');
    $order = Order::query()->firstOrFail();
    $order->forceFill(['placed_at' => '2026-11-11 17:30:09'])->save();

    $row = collect($this->getJson('/lathe/api/resources/orders?q='.$order->number)->assertOk()->json('table.rows'))->firstWhere('id', $order->id);

    // The seconds travel too, so a picked day keeps the whole time of day.
    expect($row['cells']['placed_at']['localValue'])->toBe('2026-11-11T23:30:09');

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/placed_at", ['value' => '2026-11-12T23:30:09'])
        ->assertOk()
        ->assertJsonPath('fields.placed_at.localValue', '2026-11-12T23:30:09');

    expect($order->fresh()?->placed_at->utc()->format('Y-m-d H:i:s'))->toBe('2026-11-12 17:30:09');
});

it('marks Released clearable and Placed not, through the column payload', function () {
    $released = collect($this->getJson('/lathe/api/resources/products')->assertOk()->json('table.columns'))->firstWhere('key', 'released_on');
    $placed = collect($this->getJson('/lathe/api/resources/orders')->assertOk()->json('table.columns'))->firstWhere('key', 'placed_at');

    expect($released['inline'])->toBeTrue()->and($released['nullable'])->toBeTrue()
        ->and($placed['inline'])->toBeTrue()->and($placed['nullable'])->toBeFalse();
});
