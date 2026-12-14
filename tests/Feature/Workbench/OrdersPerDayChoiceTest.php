<?php

use Carbon\CarbonImmutable;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('counts the orders of the chosen status on Orders per day', function () {
    $from = CarbonImmutable::now()->startOfDay()->subDays(29);
    $count = fn (?string $status) => Order::query()
        ->where('placed_at', '>=', $from)
        ->when($status !== null, fn ($query) => $query->where('status', $status))
        ->count();
    $sum = fn (string $query) => $this->getJson('/lathe/api/dashboards/main/widgets/orders-per-day?range=30'.$query)->assertOk()->json('value.value');

    expect($count('shipped'))->toBeGreaterThan(0)
        ->and($sum('&choice=shipped'))->toBe($count('shipped'))
        ->and($sum('&choice=paid'))->toBe($count('paid'))
        ->and($sum('&choice=all'))->toBe($count(null))
        ->and($sum(''))->toBe($count(null));
});
