<?php

use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Lathe\Testing\LatheTest;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    LatheTest::actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('offers Photos on the create and edit forms as a multiple image field of up to five', function () {
    $product = Product::query()->firstOrFail();
    $byKey = fn (array $fields) => collect($fields)->keyBy('key');

    $create = $byKey(LatheTest::resource('products')->creationFields()->assertOk()->json('fields'));
    $update = $byKey(LatheTest::resource('products')->updateFields($product->id)->assertOk()->json('fields'));

    expect($create['photos'])->toMatchArray(['component' => 'image-field', 'multiple' => true, 'maxFiles' => 5])
        ->and($update['photos'])->toMatchArray(['component' => 'image-field', 'multiple' => true, 'maxFiles' => 5]);
});

it('lists the product photos in order on the detail page and keeps them out of the index', function () {
    Storage::fake('public');
    $product = Product::query()->firstOrFail();
    $product->forceFill(['photos' => ['shots/a.jpg', 'https://cdn.example.test/b.jpg', 'shots/c.jpg']])->save();

    $photos = collect(LatheTest::resource('products')->show($product->id)->assertOk()->json('props.record.fields'))
        ->firstWhere('attribute', 'photos');

    expect(array_column($photos['value'], 'path'))->toBe(['shots/a.jpg', 'https://cdn.example.test/b.jpg', 'shots/c.jpg'])
        ->and($photos['value'][1]['preview'])->toBe('https://cdn.example.test/b.jpg')
        ->and(LatheTest::resource('products')->index()->assertOk()->json('table.rows.0.cells'))->not->toHaveKey('photos');
});
