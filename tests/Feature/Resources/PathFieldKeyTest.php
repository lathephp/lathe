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

class PathKeyOrder extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Number'),
            Field::belongsTo('Customer'),
            Field::text('Customer email', 'customer.email'),
        ];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    Lathe::registerResources(PathKeyOrder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('keys a dotted field by its whole path beside the relation column it reads through', function () {
    $json = $this->getJson('/lathe/api/resources/path-key-orders?per_page=25')->assertOk()->json();
    $order = Order::with('customer')->findOrFail($json['table']['rows'][0]['id']);

    expect(array_column($json['table']['columns'], 'key'))->toBe(['number', 'customer', 'customer.email'])
        ->and($json['table']['rows'][0]['cells']['customer.email']['value'])->toBe($order->customer->email)
        ->and($json['table']['rows'][0]['cells']['customer']['display'])->toBe($order->customer->name);
});
