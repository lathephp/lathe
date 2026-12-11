<?php

namespace Lathe\Tests\Feature\Field;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class PerRecordCalls
{
    /** @var list<string> */
    public static array $status = [];

    public static int $stage = 0;
}

class PerRecordPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function update(User $user, Order $order): bool
    {
        return true;
    }

    public function inlineEdit(User $user, Order $order): bool
    {
        return true;
    }
}

class PerRecordOrder extends Resource
{
    public static ?string $policy = PerRecordPolicy::class;

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::select('Status')->options(function (?Order $record) {
                PerRecordCalls::$status[] = $record?->exists ? 'record' : 'none';

                return match ($record?->status) {
                    null => ['pending' => 'Pending', 'paid' => 'Paid', 'shipped' => 'Shipped', 'cancelled' => 'Cancelled'],
                    'pending' => ['pending' => 'Pending', 'paid' => 'Paid', 'cancelled' => 'Cancelled'],
                    'paid' => ['paid' => 'Paid', 'shipped' => 'Shipped', 'cancelled' => 'Cancelled'],
                    // A cancelled order may not move at all.
                    'cancelled' => [],
                    default => [$record->status => ucfirst($record->status)],
                };
            })->inline(),
            Field::select('Stage', 'number')->options(function () {
                PerRecordCalls::$stage++;

                return ['early' => 'Early', 'late' => 'Late'];
            }),
            Field::select('Plain', 'total_cents')->options(['low' => 'Low', 'high' => 'High']),
        ];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    // Even ids wait for payment and odd ids are paid, so each row's expected options follow its id.
    DB::table('orders')->whereRaw('id % 2 = 0')->update(['status' => 'pending']);
    DB::table('orders')->whereRaw('id % 2 = 1')->update(['status' => 'paid']);
    Gate::define('viewLathe', fn (User $user) => true);
    Lathe::registerResources(PerRecordOrder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    PerRecordCalls::$status = [];
    PerRecordCalls::$stage = 0;
});

it('gives each index row the options of its own record', function () {
    $rows = $this->getJson('/lathe/api/resources/per-record-orders')->assertOk()->json('table.rows');

    $pending = collect($rows)->first(fn (array $row) => $row['id'] % 2 === 0);
    $paid = collect($rows)->first(fn (array $row) => $row['id'] % 2 === 1);

    expect(array_column($pending['cells']['status']['options'], 'value'))->toBe(['pending', 'paid', 'cancelled'])
        ->and(array_column($paid['cells']['status']['options'], 'value'))->toBe(['paid', 'shipped', 'cancelled']);
});

it('checks an inline save against the options of the record it saves', function () {
    $failed = $this->patchJson('/lathe/api/resources/per-record-orders/12/field/status', ['value' => 'shipped'])->assertUnprocessable();

    expect($failed->json('errors.status.0'))->toBe('The selected Status is invalid.')
        ->and(Order::findOrFail(12)->status)->toBe('pending');

    $saved = $this->patchJson('/lathe/api/resources/per-record-orders/12/field/status', ['value' => 'paid'])->assertOk();

    expect(array_column($saved->json('fields.status.options'), 'value'))->toBe(['paid', 'shipped', 'cancelled'])
        ->and(Order::findOrFail(12)->status)->toBe('paid');
});

it('runs a record closure once per row and a plain closure once per request', function () {
    $rows = $this->getJson('/lathe/api/resources/per-record-orders?per_page=25')->assertOk()->json('table.rows');

    expect($rows)->toHaveCount(25)
        ->and(array_count_values(PerRecordCalls::$status))->toEqual(['none' => 1, 'record' => 25])
        ->and(PerRecordCalls::$stage)->toBe(1);
});

it('leaves options out of the cells of a field whose options do not name the record', function () {
    $row = $this->getJson('/lathe/api/resources/per-record-orders')->assertOk()->json('table.rows.0');

    expect($row['cells']['number'])->not->toHaveKey('options')
        ->and($row['cells']['total_cents'])->not->toHaveKey('options')
        ->and($row['cells']['number'])->toHaveKeys(['value', 'display']);
});

it('refuses every value for a record whose options are empty', function () {
    Order::whereKey(14)->update(['status' => 'cancelled']);

    $this->patchJson('/lathe/api/resources/per-record-orders/14/field/status', ['value' => 'paid'])->assertUnprocessable();
    $this->patchJson('/lathe/api/resources/per-record-orders/14/field/status', ['value' => 'bogus'])->assertUnprocessable();

    expect(Order::findOrFail(14)->status)->toBe('cancelled');
});
