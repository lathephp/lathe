<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Testing\LatheTest;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->admin = User::where('email', 'admin@lathephp.com')->firstOrFail();
    LatheTest::actingAs($this->admin);
});

it('sends the units and percent affixes on the Products form fields', function () {
    $product = Product::query()->firstOrFail();
    $byKey = fn (array $fields) => collect($fields)->keyBy('key');

    $create = $byKey(LatheTest::resource('products')->creationFields()->assertOk()->json('fields'));
    $update = $byKey(LatheTest::resource('products')->updateFields($product->id)->assertOk()->json('fields'));

    expect($create['reorder_level']['suffix'])->toBe('units')
        ->and($create['discount']['suffix'])->toBe('%')
        ->and($update['reorder_level']['suffix'])->toBe('units')
        ->and($update['discount']['suffix'])->toBe('%')
        ->and($update['discount']['max'])->toBe(100)
        ->and($update['name']['suffix'] ?? null)->toBeNull();
});

it('stores the reorder level and discount as whole numbers, without the affix', function () {
    $product = Product::query()->firstOrFail();

    LatheTest::resource('products')->update($product->id, [
        'name' => $product->name,
        'category' => $product->category_id,
        'price_cents' => '12.50',
        'reorder_level' => 4,
        'discount' => 15,
    ])->assertOk();

    $row = DB::table('products')->where('id', $product->id)->first();
    expect($row->reorder_level)->toBe(4)->and($row->discount)->toBe(15);
});

it('keeps the units out of the index cell', function () {
    DB::table('products')->update(['reorder_level' => 4, 'discount' => 15]);

    $cells = LatheTest::resource('products')->index()->assertOk()->json('table.rows.0.cells');

    expect($cells['reorder_level'])->toBe(['value' => 4, 'display' => '4'])
        ->and($cells['discount'])->toBe(['value' => 15, 'display' => '15']);
});

it('sends the suffix with the record page field and the index column that draw it', function () {
    $product = Product::query()->firstOrFail();
    DB::table('products')->where('id', $product->id)->update(['reorder_level' => 4, 'discount' => 15]);

    $detail = collect(LatheTest::resource('products')->show($product->id)->assertOk()->json('props.record.fields'))->keyBy('attribute');
    $columns = collect(LatheTest::resource('products')->index()->assertOk()->json('table.columns'))->keyBy('attribute');

    expect($detail['reorder_level'])->toMatchArray(['value' => 4, 'suffix' => 'units'])
        ->and($detail['discount'])->toMatchArray(['value' => 15, 'suffix' => '%'])
        ->and($columns['reorder_level']['suffix'])->toBe('units')
        ->and($columns['discount']['suffix'])->toBe('%');
});
