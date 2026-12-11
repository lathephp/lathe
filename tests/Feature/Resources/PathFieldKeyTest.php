<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Field\FieldContext;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use LogicException;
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

class PathInlineOrder extends Resource
{
    /** @var list<Field> */
    public static array $fields = [];

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return static::$fields;
    }
}

class PathBoardOrder extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false)->board('status');
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::select('Status')->options(['pending' => 'Pending', 'paid' => 'Paid'])->inline(),
            Field::text('Customer email', 'customer.email')->inline(),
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

it('throws as the fields build for an inline dotted field that reads a to-many relation or goes deeper than one relation', function (Field $field, string $named) {
    PathInlineOrder::$fields = [$field];

    expect(fn () => PathInlineOrder::make()->fieldsFor(FieldContext::Index, LatheRequest::createFrom(request())))->toThrow(LogicException::class, $named);
})->with([
    'to-many' => [fn () => Field::number('Quantity', 'items.quantity')->inline(), '[Quantity]'],
    'deeper' => [fn () => Field::text('Category', 'customer.orders.number')->inline(), '[Category]'],
    'not a relation' => [fn () => Field::text('Code', 'number.code')->inline(), '[Code]'],
]);

it('builds an inline dotted field on a belongsTo and a plain dotted field on a to-many', function () {
    PathInlineOrder::$fields = [Field::text('Customer email', 'customer.email')->inline(), Field::number('Quantity', 'items.quantity')];

    expect(PathInlineOrder::make()->fieldsFor(FieldContext::Index, LatheRequest::createFrom(request())))->toHaveCount(2);
});

it('builds the definition of a board Resource that has an inline dotted field', function () {
    Lathe::registerResources(PathBoardOrder::class);

    expect(PathBoardOrder::make()->definition()->getBoard())->toBe('status');
});
