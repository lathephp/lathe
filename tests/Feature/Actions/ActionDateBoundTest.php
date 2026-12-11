<?php

namespace Lathe\Tests\Feature\Actions\DateBound;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Field\FieldContext;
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

/**
 * @param  array<string, mixed>  $json
 * @return array<string, mixed>
 */
function formField(array $json, string $attribute): array
{
    return collect($json['fields'])->firstWhere('attribute', $attribute);
}

it('opens Delivery by bounded by the Shipped on the form opens with', function () {
    Carbon::setTestNow('2026-12-10 09:00:00');
    $order = Order::query()->orderBy('id')->firstOrFail();

    $one = $this->getJson("/lathe/api/resources/orders/actions/ship-with-tracking/form?count=1&resourceId={$order->getKey()}")->assertOk()->json();
    $two = $this->getJson('/lathe/api/resources/orders/actions/ship-with-tracking/form?count=2')->assertOk()->json();

    expect(formField($one, 'delivery_by'))->toMatchArray(['min' => '2026-12-10', 'dependsOn' => ['shipped_on']])
        ->and(formField($two, 'delivery_by')['min'])->toBeNull();
});

it('moves the bound when Shipped on changes', function () {
    LatheTest::resource('orders')->actionDependencies('ship-with-tracking', 'shipped_on', ['shipped_on' => '2026-12-10'])
        ->assertOk()
        ->assertJsonPath('patches.delivery_by.min', '2026-12-10');
    LatheTest::resource('orders')->actionDependencies('ship-with-tracking', 'shipped_on', ['shipped_on' => '2026-12-12'])
        ->assertOk()
        ->assertJsonPath('patches.delivery_by.min', '2026-12-12');
});

it('answers 422 under delivery_by for a forged run before Shipped on, and runs on the bound itself', function () {
    $order = Order::query()->where('status', 'paid')->orderBy('id')->firstOrFail();
    $body = fn (string $deliveryBy) => ['action' => 'ship-with-tracking', 'selection' => ['mode' => 'ids', 'ids' => [$order->getKey()]], 'fields' => [
        'carrier' => 'UPS', 'tracking_number' => '1Z999', 'shipped_on' => '2026-12-10', 'delivery_by' => $deliveryBy,
    ]];

    $this->postJson('/lathe/api/resources/orders/action', $body('2026-12-09'))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['delivery_by' => 'The Delivery by field must be a date after or equal to 2026-12-10.']);
    expect($order->fresh()?->status)->toBe('paid');

    $this->postJson('/lathe/api/resources/orders/action', $body('2026-12-10'))->assertOk();
});

it('keeps a fixed min as text on the field and never sends a Closure', function () {
    $fixed = Field::date('Due')->min('2026-01-01');
    $moving = Field::date('Due')->dependsOn('shipped_on')->min(fn (array $values) => $values['shipped_on'] ?? null);

    expect($fixed->jsonSerialize()['min'])->toBe('2026-01-01')
        ->and($fixed->getRules(FieldContext::Create)['due'])->toContain('after_or_equal:2026-01-01')
        ->and($moving->jsonSerialize()['min'])->toBeNull()
        ->and(json_encode($moving->jsonSerialize()))->toBeString();
});

it('refuses a Closure bound on a date-time field, whose moments are not days', function () {
    Field::dateTime('Shipped at')->min(fn (array $values) => $values['placed_at'] ?? null);
})->throws(\LogicException::class, 'The date-time field [Shipped at] takes a fixed min(); a Closure bound is for a date field.');
