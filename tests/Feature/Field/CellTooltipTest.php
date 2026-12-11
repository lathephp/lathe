<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Testing\LatheTest;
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

/** One order's Total cell on the Orders list. */
function totalCell(Order $order): array
{
    $row = test()->getJson("/lathe/api/resources/orders?q={$order->number}")->assertOk()->json('table.rows.0');
    expect($row['id'])->toBe($order->id);

    return $row['cells']['total_cents'];
}

/** One product's Name cell on the Products list. */
function nameCell(Product $product): array
{
    $row = test()->getJson('/lathe/api/resources/products?q='.urlencode($product->name))->assertOk()->json('table.rows.0');
    expect($row['id'])->toBe($product->id);

    return $row['cells']['name'];
}

it("tips an order's Total with its item count", function () {
    $three = Order::query()->has('items', '=', 3)->firstOrFail();
    $one = Order::query()->has('items', '=', 1)->firstOrFail();

    expect(totalCell($three)['tooltip'])->toBe('3 items')
        ->and(totalCell($one)['tooltip'])->toBe('1 item');
});

it('counts the items of a page in its own query, not one per row', function () {
    $queries = fn (int $perPage) => (function () use ($perPage) {
        $count = 0;
        DB::listen(function () use (&$count) {
            $count++;
        });
        $this->getJson("/lathe/api/resources/orders?per_page={$perPage}")->assertOk();

        return $count;
    })->call($this);

    expect($queries(50))->toBe($queries(25));
});

// The list's table cuts it and tips it whole, and a phone card, which has room, shows it all.
it('sends a long product name whole with the limit its list cuts it at', function () {
    $product = Product::query()->firstOrFail();
    $product->forceFill(['name' => 'Mechanical keyboard with brown switches'])->save();

    expect(nameCell($product))->toBe([
        'value' => 'Mechanical keyboard with brown switches',
        'display' => 'Mechanical keyboard with brown switches',
        'limit' => 20,
    ]);
});

it('leaves a name of 20 characters or fewer whole and untipped', function () {
    $product = Product::query()->firstOrFail();
    $product->forceFill(['name' => 'Twenty chars exactly'])->save();

    expect(nameCell($product))->toBe(['value' => 'Twenty chars exactly', 'display' => 'Twenty chars exactly']);
});

it("shows the whole name on the product's page and edit form", function () {
    $product = Product::query()->firstOrFail();
    $product->forceFill(['name' => 'Mechanical keyboard with brown switches'])->save();

    $detail = collect(LatheTest::resource('products')->show($product->id)->assertOk()->json('props.record.fields'))->firstWhere('key', 'name');
    $edit = collect(LatheTest::resource('products')->updateFields($product->id)->assertOk()->json('fields'))->firstWhere('key', 'name');

    expect($detail['display'])->toBe('Mechanical keyboard with brown switches')
        ->and($detail)->not->toHaveKey('tooltip')
        ->and($edit['value'])->toBe('Mechanical keyboard with brown switches');
});

it('sends no tooltip when its closure gives an empty text or false', function (mixed $nothing) {
    $field = Field::text('Name')->tooltip(fn () => $nothing);

    expect($field->indexCell(Product::firstOrFail()))->not->toHaveKey('tooltip');
})->with(['', false, null]);
