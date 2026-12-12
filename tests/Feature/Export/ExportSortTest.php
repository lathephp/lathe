<?php

namespace Lathe\Tests\Feature\Export;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Lathe\Actions\Export\Export;
use Lathe\Actions\Export\ExportAction;
use Lathe\Actions\Export\ProcessExport;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class SortedExportPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function view(User $user, Customer $customer): bool
    {
        return true;
    }

    public function export(User $user): bool
    {
        return true;
    }
}

/**
 * Customers with the sum of their orders, which the index query adds as an alias.
 */
class SortedExportCustomer extends Resource
{
    public static ?string $policy = SortedExportPolicy::class;

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Customer::class)->title('name')->canonical(false)->bulkInlineMax(100000);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Name')->sortable(),
            Field::number('Spent', 'orders_sum_total_cents')->sortable(),
        ];
    }

    public function actions(LatheRequest $request): array
    {
        return [ExportAction::make()];
    }

    public static function indexQuery(LatheRequest $request, Builder $query): Builder
    {
        return $query->withSum('orders', 'total_cents');
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Storage::fake('local');
    Lathe::registerResources(SortedExportCustomer::class);
    Gate::define('viewLathe', fn (User $user) => $user->email === 'admin@lathephp.com');
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * Runs an export of every customer with the sort given and answers its CSV rows, header first.
 *
 * @return list<list<string|null>>
 */
function sortedExportRows(mixed $test, ?string $sort): array
{
    $selection = ['mode' => 'ids', 'ids' => DB::table('customers')->pluck('id')->all(), 'sort' => $sort];
    $url = $test->postJson('/lathe/api/resources/sorted-export-customers/action', ['action' => 'export', 'selection' => $selection, 'fields' => ['filename' => 'customers']])
        ->assertOk()
        ->json('result.effect.url');
    $content = (string) $test->get($url)->assertOk()->streamedContent();
    $content = str_starts_with($content, "\xEF\xBB\xBF") ? substr($content, 3) : $content;

    return array_map(fn (string $line) => str_getcsv($line, ',', '"', ''), explode("\n", trim($content)));
}

it('writes the rows in the selection sort, the biggest spender first, with the Spent value', function () {
    $top = DB::table('orders')->groupBy('customer_id')->selectRaw('customer_id, sum(total_cents) as spent')->orderByDesc('spent')->first();
    $rows = sortedExportRows($this, '-orders_sum_total_cents');

    expect($rows[0])->toBe(['Name', 'Spent'])
        ->and($rows[1][0])->toBe(DB::table('customers')->where('id', $top?->customer_id)->value('name'))
        ->and((int) $rows[1][1])->toBe((int) $top?->spent)
        ->and(count($rows))->toBe(DB::table('customers')->count() + 1);

    $spent = array_map(fn (array $row) => (int) $row[1], array_slice($rows, 1));
    $descending = $spent;
    rsort($descending);

    expect($spent)->toBe($descending);
});

it('keeps the order by key when the selection has no sort', function () {
    $rows = sortedExportRows($this, null);
    $names = DB::table('customers')->orderBy('id')->pluck('name')->all();

    expect(array_column(array_slice($rows, 1), 0))->toBe($names);
});

it('answers 422 on sort for a key no field declares, and queues no export', function () {
    Queue::fake();

    $this->postJson('/lathe/api/resources/sorted-export-customers/action', ['action' => 'export', 'selection' => ['mode' => 'ids', 'ids' => [1, 2], 'sort' => 'password'], 'fields' => ['filename' => 'customers']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['sort' => 'sort is invalid']);

    Queue::assertNotPushed(ProcessExport::class);
    expect(Export::count())->toBe(0);
});
