<?php

namespace Lathe\Tests\Feature\Actions\Tone;

use Illuminate\Support\Facades\Gate;
use Lathe\Actions\Action;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class ToneRuns
{
    /** @var list<int> */
    public static array $ran = [];
}

class ToneOrders extends Resource
{
    public static ?string $policy = NoDestructivePolicy::class;

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [];
    }

    public function actions(LatheRequest $request): array
    {
        return [Action::make()->withName('Flag')->withUriKey('flag')->tone('danger')->handleUsing(function ($fields, $models) {
            foreach ($models as $order) {
                ToneRuns::$ran[] = $order->getKey();
            }
        })];
    }
}

class NoDestructivePolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function runAction(User $user, Order $order, Action $action): bool
    {
        return true;
    }

    public function runDestructiveAction(User $user, Order $order, Action $action): bool
    {
        return false;
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    Lathe::registerResources(ToneOrders::class);
    ToneRuns::$ran = [];
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('sends Mark paid in the success tone and Reship in the warning tone', function () {
    $actions = collect($this->getJson('/lathe/api/resources/orders/actions?display=index')->assertOk()->json('actions'));

    expect($actions->firstWhere('uriKey', 'mark-paid')['tone'])->toBe('success')
        ->and($actions->firstWhere('uriKey', 'reship')['tone'])->toBe('warning');
});

// A tone only colours the menu entry: a red one is not destructive, so no runDestructiveAction is asked.
it('runs a danger-toned action for a user the policy denies runDestructiveAction', function () {
    $flag = collect($this->getJson('/lathe/api/resources/tone-orders/actions?display=index')->assertOk()->json('actions'))->firstWhere('uriKey', 'flag');

    $this->postJson('/lathe/api/resources/tone-orders/action', ['action' => 'flag', 'selection' => ['mode' => 'ids', 'ids' => [1]], 'fields' => []])->assertOk();

    expect($flag['tone'])->toBe('danger')
        ->and($flag['destructive'])->toBeFalse()
        ->and(ToneRuns::$ran)->toBe([1]);
});
