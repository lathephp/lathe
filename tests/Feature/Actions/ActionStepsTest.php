<?php

namespace Lathe\Tests\Feature\Actions\Steps;

use Illuminate\Support\Facades\Gate;
use Lathe\ActionEvents\ActionEvent;
use Lathe\Actions\Action;
use Lathe\Actions\Step;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\ResourceDefinition;
use Lathe\Testing\LatheTest;
use Workbench\App\Lathe\Resources\Order as OrderResource;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

/** Orders under another key, with the actions a test declares. */
class StepsOrders extends OrderResource
{
    /** @var list<Action> */
    public static array $declared = [];

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false);
    }

    public function actions(LatheRequest $request): array
    {
        return static::$declared;
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    Lathe::registerResources(StepsOrders::class);
    StepsOrders::$declared = [];
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * @param  list<int|string>  $ids
 * @param  array<string, mixed>  $fields
 * @return array<string, mixed>
 */
function shipBody(array $ids, array $fields): array
{
    return ['action' => 'ship-with-tracking', 'selection' => ['mode' => 'ids', 'ids' => $ids], 'fields' => $fields];
}

it('flattens the steps into the fields every caller reads', function () {
    $action = new class extends Action
    {
        public function steps(LatheRequest $request): array
        {
            return [
                Step::make('One')->fields([Field::text('A')]),
                Step::make('Two')->fields([Field::text('B'), Field::text('C')]),
            ];
        }
    };

    expect(array_map(fn (Field $field) => $field->attribute(), $action->fields(app(LatheRequest::class))))->toBe(['a', 'b', 'c']);
});

it('sends Ship with tracking its two steps and every field on the form', function () {
    $json = $this->getJson('/lathe/api/resources/orders/actions/ship-with-tracking/form?count=2')->assertOk()->json();

    expect($json['steps'])->toBe([
        ['label' => 'Carrier', 'fields' => ['carrier', 'tracking_number']],
        ['label' => 'Dates', 'fields' => ['shipped_on', 'delivery_by']],
    ])->and(array_column($json['fields'], 'attribute'))->toBe(['carrier', 'tracking_number', 'shipped_on', 'delivery_by']);
});

it('sends no steps for an action with plain fields', function () {
    $json = $this->getJson('/lathe/api/resources/orders/actions/refund/form?count=1')->assertOk()->json();

    expect($json)->not->toHaveKey('steps');
});

it('answers 422 for a forged run with no tracking number', function () {
    $order = Order::query()->orderBy('id')->firstOrFail();

    $this->postJson('/lathe/api/resources/orders/action', shipBody([$order->getKey()], ['carrier' => 'UPS', 'shipped_on' => '2026-12-10']))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['tracking_number' => 'The tracking number field is required.']);

    expect($order->fresh()?->status)->not->toBe('shipped');
});

it('runs once on Run and names the order, carrier and tracking number in the toast', function () {
    $order = Order::query()->where('status', 'paid')->orderBy('id')->firstOrFail();

    $json = $this->postJson('/lathe/api/resources/orders/action', shipBody([$order->getKey()], [
        'carrier' => 'UPS', 'tracking_number' => '1Z999', 'shipped_on' => '2026-12-10', 'delivery_by' => '2026-12-14',
    ]))->assertOk()->json();

    expect($json['result']['message'])->toBe("Shipped {$order->number} with UPS 1Z999")
        ->and($order->fresh()?->status)->toBe('shipped');
});

it('checks one step without running the action', function () {
    $order = Order::query()->where('status', 'paid')->orderBy('id')->firstOrFail();
    $events = ActionEvent::query()->count();

    $this->postJson('/lathe/api/resources/orders/action/check', [...shipBody([$order->getKey()], ['carrier' => 'UPS']), 'step' => 0])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['tracking_number' => 'The tracking number field is required.'])
        ->assertJsonMissingValidationErrors(['shipped_on', 'delivery_by']);

    $this->postJson('/lathe/api/resources/orders/action/check', [...shipBody([$order->getKey()], ['carrier' => 'UPS', 'tracking_number' => '1Z999']), 'step' => 0])
        ->assertNoContent();

    expect($order->fresh()?->status)->toBe('paid')
        ->and(ActionEvent::query()->count())->toBe($events);
});

it('answers 404 for a step check of an unknown action and 422 for a step the action lacks', function () {
    $this->postJson('/lathe/api/resources/orders/action/check', ['action' => 'nowhere', 'selection' => ['mode' => 'ids', 'ids' => [1]], 'fields' => [], 'step' => 0])
        ->assertNotFound();
    $this->postJson('/lathe/api/resources/orders/action/check', [...shipBody([1], []), 'step' => 5])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['step']);
});

it('checks a step of an action run from a lens', function () {
    LatheTest::resource('orders')->lens('pending-orders')->checkActionStep('ship-with-tracking', 0, ['mode' => 'ids', 'ids' => [1]], ['carrier' => 'UPS'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['tracking_number']);
});

it('opens the modal for an action that declares only steps', function () {
    $json = $this->getJson('/lathe/api/resources/orders/actions?display=index')->assertOk()->json();

    expect(collect($json['actions'])->firstWhere('uriKey', 'ship-with-tracking'))->toMatchArray(['withoutConfirmation' => false]);
});

it('numbers the steps the user sees, so Next checks the step on screen', function () {
    StepsOrders::$declared = [(new class extends Action
    {
        public function steps(LatheRequest $request): array
        {
            return [
                Step::make('Approval')->fields([Field::text('Approver')->canSee(fn () => false)]),
                Step::make('Carrier')->fields([Field::text('Tracking number')->required()]),
            ];
        }
    })->withUriKey('gated')];

    $json = $this->getJson('/lathe/api/resources/steps-orders/actions/gated/form?count=1')->assertOk()->json();

    expect(array_column($json['steps'], 'label'))->toBe(['Carrier']);
    $this->postJson('/lathe/api/resources/steps-orders/action/check', ['action' => 'gated', 'selection' => ['mode' => 'ids', 'ids' => [1]], 'fields' => [], 'step' => 0])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['tracking_number']);
});
