<?php

use Illuminate\Support\Facades\Gate;
use Lathe\Http\Requests\LatheRequest;
use Lathe\SavedTabs\SavedTab;
use Lathe\SavedTabs\SchemaHash;
use Workbench\App\Lathe\Resources\Order;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order as OrderModel;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('lists products by name, A to Z, when the URL names no sort', function () {
    $ids = array_column($this->getJson('/lathe/api/resources/products')->assertOk()->json('table.rows'), 'id');

    expect($ids)->toBe(Product::query()->orderBy('name')->orderBy('id')->limit(25)->pluck('id')->all());
});

it('lists the latest Placed order first, though its key is the lowest', function () {
    $oldest = OrderModel::query()->orderBy('id')->firstOrFail();
    $oldest->forceFill(['placed_at' => now()->addDay()])->save();

    $json = $this->getJson('/lathe/api/resources/orders')->assertOk()->json();

    expect($json['table']['rows'][0]['id'])->toBe($oldest->id)
        // The default is no sort of the URL's, so a click on Placed starts from ascending.
        ->and($json['state']['sort'])->toBe('');
});

it('lets a sort in the URL replace the default, and an empty one bring it back', function () {
    $cheapest = Product::query()->orderBy('price_cents')->orderBy('id')->value('id');
    $first = Product::query()->orderBy('name')->orderBy('id')->value('id');

    expect($this->getJson('/lathe/api/resources/products?sort=price_cents')->json('table.rows.0.id'))->toBe($cheapest)
        ->and($this->getJson('/lathe/api/resources/products?sort=')->json('table.rows.0.id'))->toBe($first);
});

it("keeps a saved tab's own sort over the default", function () {
    $admin = User::where('email', 'admin@lathephp.com')->firstOrFail();
    $tab = SavedTab::create([
        'user_id' => (string) $admin->getKey(),
        'resource_class' => Order::class,
        'name' => 'Smallest',
        'filters' => [],
        'sort' => 'total_cents',
        'position' => 1,
        'schema_hash' => SchemaHash::for(Order::make(), LatheRequest::createFrom(request())),
    ]);

    $json = $this->getJson("/lathe/api/resources/orders?saved_tab={$tab->id}")->assertOk()->json();

    expect($json['table']['rows'][0]['id'])->toBe(OrderModel::query()->orderBy('total_cents')->orderBy('id')->value('id'))
        ->and($json['state']['sort'])->toBe('total_cents');
});

it('lists newest key first on a Resource with no default sort', function () {
    expect($this->getJson('/lathe/api/resources/customers')->assertOk()->json('table.rows.0.id'))->toBe(Customer::query()->max('id'));
});
