<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Support\Timezone;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class ListStateOrder extends Resource
{
    /** @var list<array<string, mixed>> */
    public static array $seen = [];

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::select('Status')->options(['pending', 'paid', 'shipped', 'cancelled'])->inline(),
            Field::text('Number')->displayUsing(function (string $value, LatheRequest $request) {
                self::$seen[] = [
                    'tab' => $request->query('tab'),
                    'group' => $request->query('group'),
                    'q' => $request->query('q'),
                    'filter' => $request->query('filter'),
                    'page' => $request->query('page'),
                ];

                return $value;
            }),
        ];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    Lathe::registerResources(ListStateOrder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    ListStateOrder::$seen = [];
});

it("runs a save's index closures with the list's tab, group, search, filter and page", function () {
    $order = Order::query()->where('status', 'pending')->firstOrFail();

    $this->patchJson("/lathe/api/resources/list-state-orders/{$order->id}/field/status?tab=pending&group=placed&q=ORD-10&filter[status]=pending&page=2", ['value' => 'paid'])->assertOk();

    expect(ListStateOrder::$seen)->not->toBe([])
        ->and(ListStateOrder::$seen[0])->toBe(['tab' => 'pending', 'group' => 'placed', 'q' => 'ORD-10', 'filter' => ['status' => 'pending'], 'page' => '2']);
});

it('finds the record the save names even when it no longer matches the sent filter and tab', function () {
    $order = Order::query()->where('status', 'paid')->firstOrFail();

    $this->patchJson("/lathe/api/resources/list-state-orders/{$order->id}/field/status?tab=pending&filter[status]=pending", ['value' => 'shipped'])->assertOk();

    expect($order->fresh()?->status)->toBe('shipped');
});

it('saves from an older client that sends no list query, its closures reading no tab, search or filter', function () {
    $order = Order::query()->where('status', 'pending')->firstOrFail();

    $this->patchJson("/lathe/api/resources/list-state-orders/{$order->id}/field/status", ['value' => 'paid'])->assertOk();

    expect(ListStateOrder::$seen[0])->toBe(['tab' => null, 'group' => null, 'q' => null, 'filter' => null, 'page' => null]);
});

it("reads only the time in Orders' Placed cells while the list is grouped by Placed, before and after a save", function () {
    $zone = app(Timezone::class)->forRequest(request());
    $order = Order::query()->where('status', 'pending')->firstOrFail();
    $order->forceFill(['placed_at' => Carbon::parse('2026-11-11 14:30', $zone)])->save();

    $grouped = collect($this->getJson("/lathe/api/resources/orders?group=placed&q={$order->number}")->assertOk()->json('table.rows'))
        ->firstWhere('id', $order->id);
    $saved = $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status?group=placed", ['value' => 'paid'])->assertOk();
    $plain = $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'cancelled'])->assertOk();

    expect($grouped['cells']['placed_at']['display'] ?? null)->toBe('14:30')
        ->and($saved->json('fields.placed_at.display'))->toBe('14:30')
        ->and($plain->json('fields.placed_at.value'))->toStartWith('2026-11-11T');
});

it('reads the time in Placed cells with the direction the group control writes', function () {
    $zone = app(Timezone::class)->forRequest(request());
    $order = Order::query()->where('status', 'pending')->firstOrFail();
    $order->forceFill(['placed_at' => Carbon::parse('2026-11-11 14:30', $zone)])->save();

    $row = $this->getJson("/lathe/api/resources/orders?group=placed:desc&q={$order->number}")->assertOk()->json('table.rows.0');
    $saved = $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status?group=placed:asc", ['value' => 'paid'])->assertOk();

    expect($row['cells']['placed_at']['display'])->toBe('14:30')
        ->and($saved->json('fields.placed_at.display'))->toBe('14:30');
});
