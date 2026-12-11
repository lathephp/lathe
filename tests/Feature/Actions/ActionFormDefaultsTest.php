<?php

namespace Lathe\Tests\Feature\Actions\FormDefaults;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Lathe\Actions\Action;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Lenses\CustomerTotals;
use Workbench\App\Lathe\Resources\Order;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order as OrderModel;
use Workbench\App\Models\User;
use Workbench\App\Policies\OrderPolicy;
use Workbench\Database\Seeders\DemoSeeder;

/** Orders under another key, with the actions a test declares. */
class DefaultsOrders extends Order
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

    public function lenses(LatheRequest $request): array
    {
        return [new DefaultsTotals];
    }
}

/** Customer totals, a lens grouped by customer, with the actions a test declares. */
class DefaultsTotals extends CustomerTotals
{
    /** @var list<Action> */
    public static array $declared = [];

    public function uriKey(): string
    {
        return 'defaults-totals';
    }

    public function actions(LatheRequest $request): array
    {
        return static::$declared;
    }
}

class HiddenOrderPolicy extends OrderPolicy
{
    public function view(User $user, OrderModel $order): bool
    {
        return false;
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    Lathe::registerResources(DefaultsOrders::class);
    DefaultsOrders::$declared = [];
    DefaultsTotals::$declared = [];
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

function orderOfCountry(string $country): OrderModel
{
    $customer = Customer::query()->where('country', $country)->has('orders')->orderBy('id')->firstOrFail();

    return OrderModel::query()->where('customer_id', $customer->getKey())->orderBy('id')->firstOrFail();
}

/**
 * The value each field of the form opens with.
 *
 * @param  array<string, mixed>  $json
 * @return array<string, mixed>
 */
function openValues(array $json): array
{
    return array_column($json['fields'], 'value', 'attribute');
}

it('fills Ship with tracking from the one order it runs on', function () {
    Carbon::setTestNow('2026-12-11 22:30:00');
    $us = orderOfCountry('US');
    $gb = orderOfCountry('GB');

    $fromUs = $this->withHeader('X-Bench-Timezone', 'Asia/Dhaka')
        ->getJson("/lathe/api/resources/orders/actions/ship-with-tracking/form?count=1&resourceId={$us->getKey()}")->assertOk()->json();
    $fromGb = $this->getJson("/lathe/api/resources/orders/actions/ship-with-tracking/form?count=1&resourceId={$gb->getKey()}")->assertOk()->json();

    expect(openValues($fromUs))->toMatchArray(['carrier' => 'UPS', 'shipped_on' => '2026-12-12'])
        ->and(openValues($fromGb)['carrier'])->toBe('DHL');
});

it('opens with the fields own defaults on several orders and never asks formDefaults', function () {
    DefaultsOrders::$declared = [(new class extends Action
    {
        public function fields(LatheRequest $request): array
        {
            return [Field::text('Note')->default('plain')];
        }
    })->withUriKey('note')->formDefaults(fn () => throw new \RuntimeException('formDefaults ran on several records.'))];

    $json = $this->getJson('/lathe/api/resources/defaults-orders/actions/note/form?count=2')->assertOk()->json();

    expect(openValues($json))->toBe(['note' => 'plain']);
});

it('passes the record and the request to formDefaults and keeps defaults for keys it leaves out', function () {
    $order = OrderModel::query()->orderBy('id')->firstOrFail();
    DefaultsOrders::$declared = [(new class extends Action
    {
        public function fields(LatheRequest $request): array
        {
            return [Field::text('Note')->default('plain'), Field::text('Number')];
        }
    })->withUriKey('note')->formDefaults(fn (Model $record, LatheRequest $request) => ['number' => $record->getAttribute('number').' '.$request->query('count')])];

    $json = $this->getJson("/lathe/api/resources/defaults-orders/actions/note/form?count=1&resourceId={$order->getKey()}")->assertOk()->json();

    expect(openValues($json))->toBe(['note' => 'plain', 'number' => "{$order->number} 1"]);
});

it('fills nothing from a grouped lens row, whose key names no order', function () {
    $customer = Customer::query()->has('orders')->orderBy('id')->firstOrFail();
    DefaultsTotals::$declared = [(new class extends Action
    {
        public function fields(LatheRequest $request): array
        {
            return [Field::text('Note')];
        }
    })->withUriKey('note')->formDefaults(fn () => throw new \RuntimeException('formDefaults ran on a lens row.'))];

    $json = $this->getJson("/lathe/api/resources/defaults-orders/lenses/defaults-totals/actions/note/form?count=1&resourceId={$customer->getKey()}")->assertOk()->json();

    expect(openValues($json))->toBe(['note' => null]);
});

it('never asks formDefaults about a record the user may not view', function () {
    Gate::policy(OrderModel::class, HiddenOrderPolicy::class);
    $order = OrderModel::query()->orderBy('id')->firstOrFail();
    DefaultsOrders::$declared = [(new class extends Action
    {
        public function fields(LatheRequest $request): array
        {
            return [Field::text('Note')];
        }
    })->withUriKey('note')->formDefaults(fn () => throw new \RuntimeException('formDefaults read a record the user may not view.'))];

    $json = $this->getJson("/lathe/api/resources/defaults-orders/actions/note/form?count=1&resourceId={$order->getKey()}")->assertOk()->json();

    expect(openValues($json))->toBe(['note' => null]);
});
