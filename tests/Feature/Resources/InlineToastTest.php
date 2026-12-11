<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class ToastOrder extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::select('Status')->options(['pending', 'paid', 'shipped', 'cancelled'])->inline()->inlineToast('Status saved'),
            Field::text('Number')->inline(),
        ];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    Lathe::registerResources(ToastOrder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it("answers a save with the field's toast text, and with none for a field that sets no toast", function () {
    $order = Order::query()->where('status', 'pending')->firstOrFail();

    $status = $this->patchJson("/lathe/api/resources/toast-orders/{$order->id}/field/status", ['value' => 'paid'])->assertOk();
    $number = $this->patchJson("/lathe/api/resources/toast-orders/{$order->id}/field/number", ['value' => 'ORD-X1'])->assertOk();

    expect($status->json('toast'))->toBe('Status saved')
        ->and($number->json())->not->toHaveKey('toast');
});

it("writes Orders' Status toast from the saved record", function () {
    $pending = Order::query()->where('status', 'pending')->firstOrFail();
    $paid = Order::query()->where('status', 'paid')->firstOrFail();

    $this->patchJson("/lathe/api/resources/orders/{$pending->id}/field/status", ['value' => 'paid'])
        ->assertOk()
        ->assertJsonPath('toast', "{$pending->number} is now Paid");
    $this->patchJson("/lathe/api/resources/orders/{$paid->id}/field/status", ['value' => 'shipped'])
        ->assertOk()
        ->assertJsonPath('toast', "{$paid->number} is now Shipped");
});

it('answers a refused save with its error and no toast', function () {
    $order = Order::query()->where('status', 'pending')->firstOrFail();

    $refused = $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'lost'])->assertUnprocessable();

    expect($refused->json())->not->toHaveKey('toast');
});
