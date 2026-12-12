<?php

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it("links a customer's Orders count to Orders filtered to that customer, with that many rows", function () {
    $customer = Customer::query()->withCount('orders')->findOrFail(1);
    $rows = $this->getJson('/lathe/api/resources/customers?q='.rawurlencode($customer->email))->assertOk()->json('table.rows');
    $cell = collect($rows)->firstWhere('id', 1)['cells']['orders'];

    expect($cell['url'])->toBe('/lathe/resources/orders?filter[customer]=1')
        ->and($cell)->not->toHaveKey('newTab')
        ->and((int) $cell['value'])->toBe($customer->orders_count);

    $orders = $this->getJson('/lathe/api/resources/orders?filter[customer]=1&per_page=100')->assertOk();

    expect($orders->json('table.rows'))->toHaveCount($customer->orders_count)
        ->and($orders->json('filters.applied.customer'))->not->toBeNull()
        ->and(json_encode($orders->json('filters.labels')))->toContain($customer->name);
});

it('opens a link in a new tab when asked', function () {
    $cell = Field::text('Name')->linkTo(fn (Customer $customer) => "https://example.com/{$customer->id}")->openInNewTab()->indexCell(Customer::query()->findOrFail(1));

    expect($cell['url'])->toBe('https://example.com/1')->and($cell['newTab'])->toBeTrue();
});

it('leaves the cell as text when the closure gives no URL', function () {
    $cell = Field::text('Name')->linkTo(fn () => null)->openInNewTab()->indexCell(Customer::query()->findOrFail(1));

    expect($cell)->not->toHaveKey('url')->not->toHaveKey('newTab');
});

it('refuses a URL the browser would run as script', function (string $url) {
    $cell = Field::text('Name')->linkTo(fn () => $url)->indexCell(Customer::query()->findOrFail(1));

    expect($cell)->not->toHaveKey('url');
})->with(['javascript:alert(1)', ' JavaScript:alert(1)', "java\tscript:alert(1)", 'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)']);
