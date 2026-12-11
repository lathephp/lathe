<?php

namespace Lathe\Tests\Feature\Field;

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Groups\Group;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class BlankRecordPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function create(User $user): bool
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

class BlankRecordOrder extends Resource
{
    /** @var list<bool> whether each run got a saved order */
    public static array $runs = [];

    public static int $plain = 0;

    /** The Board builds its field once more, so a count of runs leaves it off. */
    public static bool $board = true;

    public static ?string $policy = BlankRecordPolicy::class;

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        $definition->model(Order::class)->title('number')->canonical(false);

        return self::$board ? $definition->board('status') : $definition;
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Number')->required(),
            // Typed as an Order, not nullable: a run with no row must still get one.
            Field::select('Status')->options(function (Order $record) {
                self::$runs[] = $record->exists;

                return match ($record->status) {
                    'pending' => ['pending' => 'Pending', 'paid' => 'Paid', 'cancelled' => 'Cancelled'],
                    'paid' => ['paid' => 'Paid', 'shipped' => 'Shipped', 'cancelled' => 'Cancelled'],
                    'shipped', 'cancelled' => [$record->status => ucfirst($record->status)],
                    default => ['pending' => 'Pending', 'paid' => 'Paid', 'shipped' => 'Shipped', 'cancelled' => 'Cancelled'],
                };
            })->inline()->filterable(),
            Field::select('Channel', 'number')->options(function () {
                self::$plain++;

                return ['web' => 'Web', 'phone' => 'Phone'];
            })->filterable(),
        ];
    }

    public function groups(LatheRequest $request): array
    {
        return [Group::make('status')];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    Lathe::registerResources(BlankRecordOrder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    BlankRecordOrder::$runs = [];
    BlankRecordOrder::$plain = 0;
    BlankRecordOrder::$board = true;
});

$all = ['pending', 'paid', 'shipped', 'cancelled'];

it('lists every status on the column, for a new record and in the filter built from the field', function () use ($all) {
    $columns = collect($this->getJson('/lathe/api/resources/blank-record-orders')->assertOk()->json('table.columns'))->keyBy('key');
    $form = collect($this->getJson('/lathe/api/resources/blank-record-orders/creation-fields')->assertOk()->json('fields'))->keyBy('attribute');
    $filters = collect($this->getJson('/lathe/api/resources/blank-record-orders/filters')->assertOk()->json())->flatten(1)->firstWhere('name', 'Status');

    expect(array_column($columns['status']['options'], 'value'))->toBe($all)
        ->and(array_column($form['status']['options'], 'value'))->toBe($all)
        ->and(collect($filters['options'] ?? [])->pluck('value')->all())->toBe($all)
        ->and(BlankRecordOrder::$runs)->toContain(false);
});

it('keeps four Board columns, and a Board column of an option answers', function () use ($all) {
    $board = $this->getJson('/lathe/api/resources/blank-record-orders')->assertOk()->json('table.board.field.options');
    $paid = $this->getJson('/lathe/api/resources/blank-record-orders/board?column=paid')->assertOk();
    // Grouped by Status, the group titles read the column's list.
    $this->getJson('/lathe/api/resources/blank-record-orders?group=status')->assertOk();

    expect(array_column($board, 'value'))->toBe($all)
        ->and($paid->json())->not->toBeNull();
});

it('runs without a row as often as a closure that takes no record runs at all', function () {
    BlankRecordOrder::$board = false;
    $this->getJson('/lathe/api/resources/blank-record-orders?per_page=25')->assertOk();

    expect(array_count_values(array_map(fn (bool $saved) => $saved ? 'record' : 'none', BlankRecordOrder::$runs)))->toEqual(['none' => BlankRecordOrder::$plain, 'record' => 25])
        ->and(BlankRecordOrder::$plain)->toBeGreaterThan(0);
});
