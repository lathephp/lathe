<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Log;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

/** Orders toned pink for one order, which no style draws. */
class PinkOrder extends Resource
{
    public static ?int $pink = null;

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false)->searchable(['number'])
            ->rowTone(fn (Model $order) => $order->getKey() === self::$pink ? 'pink' : null);
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::text('Number')];
    }
}

/** Orders toned by status, with a Status that saves inline and does not reload the list. */
class TonedOrder extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false)->searchable(['number'])
            ->rowTone(fn (Order $order) => $order->status === 'cancelled' ? 'muted' : null);
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::select('Status')->options(['pending', 'paid', 'shipped', 'cancelled'])->inline()];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    Lathe::registerResources(PinkOrder::class, TonedOrder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/** The row of one order on a Resource's list, found by its number. */
function toneRow(string $uriKey, Order $order): array
{
    $row = test()->getJson("/lathe/api/resources/{$uriKey}?q={$order->number}")->assertOk()->json('table.rows.0');
    expect($row['id'])->toBe($order->id);

    return $row;
}

it('tones a cancelled order muted, a pending order 8 days old warning, and a paid order not at all', function () {
    $cancelled = Order::query()->where('status', 'cancelled')->firstOrFail();
    $stale = Order::query()->where('status', 'pending')->firstOrFail();
    $stale->forceFill(['placed_at' => now()->subDays(8)])->save();
    $fresh = Order::query()->where('status', 'pending')->whereKeyNot($stale->id)->firstOrFail();
    $fresh->forceFill(['placed_at' => now()->subDays(2)])->save();
    $paid = Order::query()->where('status', 'paid')->firstOrFail();

    expect(toneRow('orders', $cancelled)['tone'])->toBe('muted')
        ->and(toneRow('orders', $stale)['tone'])->toBe('warning')
        ->and(toneRow('orders', $fresh))->not->toHaveKey('tone')
        ->and(toneRow('orders', $paid))->not->toHaveKey('tone');
});

it('throws naming the Resource and the tone when a closure returns one no style draws, in debug', function () {
    config(['app.debug' => true]);
    $order = Order::query()->firstOrFail();
    PinkOrder::$pink = $order->id;
    $this->withoutExceptionHandling();

    expect(fn () => $this->getJson("/lathe/api/resources/pink-orders?q={$order->number}"))
        ->toThrow(\LogicException::class, PinkOrder::class)
        ->and(fn () => $this->getJson("/lathe/api/resources/pink-orders?q={$order->number}"))
        ->toThrow(\LogicException::class, '"pink"');
});

it('draws the row with no tone and logs one warning when debug is off', function () {
    config(['app.debug' => false]);
    $order = Order::query()->firstOrFail();
    PinkOrder::$pink = $order->id;
    Log::spy();

    expect(toneRow('pink-orders', $order))->not->toHaveKey('tone');

    Log::shouldHaveReceived('warning')->once()->withArgs(fn (string $message) => str_contains($message, PinkOrder::class) && str_contains($message, '"pink"'));
});

it("answers an inline save with the row's new tone", function () {
    $order = Order::query()->where('status', 'pending')->firstOrFail();

    $this->patchJson("/lathe/api/resources/toned-orders/{$order->id}/field/status", ['value' => 'cancelled'])
        ->assertOk()
        ->assertJsonPath('tone', 'muted');

    $back = $this->patchJson("/lathe/api/resources/toned-orders/{$order->id}/field/status", ['value' => 'pending'])->assertOk()->json();

    expect($back)->not->toHaveKey('tone');
});
