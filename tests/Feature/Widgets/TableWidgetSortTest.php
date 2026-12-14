<?php

use Carbon\CarbonImmutable;
use Illuminate\Testing\TestResponse;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Tests\Fixtures\Dashboards\Cards;
use Lathe\Widgets\MetricTableRow;
use Lathe\Widgets\TableWidget;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

/**
 * A table whose rows follow the sort it is asked for, and which counts how often rows() runs.
 */
class SortProbe extends TableWidget
{
    public static int $calls = 0;

    /** @var list<array<string, mixed>|MetricTableRow> */
    public static array $rows = [];

    /** @var list<array<string, mixed>> */
    public static array $columns = [];

    public static ?string $seenKey = null;

    public static ?string $seenDirection = null;

    public function columns(): array
    {
        return static::$columns;
    }

    public function rows(LatheRequest $request): array
    {
        static::$calls++;
        static::$seenKey = $this->sortKey($request);
        static::$seenDirection = $this->sortDirection($request);

        return static::$rows;
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    SortProbe::$calls = 0;
    SortProbe::$seenKey = SortProbe::$seenDirection = null;
    SortProbe::$columns = [
        ['key' => 'name', 'label' => 'Name'],
        ['key' => 'n', 'label' => 'N', 'align' => 'right', 'sortable' => true, 'summary' => 'sum', 'prefix' => '$', 'format' => '.00'],
        ['key' => 'plain', 'label' => 'Plain', 'sortable' => false],
    ];
    SortProbe::$rows = [['name' => 'a', 'n' => 1.5, 'plain' => 'x'], ['name' => 'b', 'n' => 2, 'plain' => 'y'], ['name' => 'c', 'n' => 'n/a', 'plain' => 'z']];
    Cards::$widgets = [new SortProbe];
    Lathe::registerDashboards(Cards::class);
});

function probe(string $query = ''): TestResponse
{
    return test()->getJson('/lathe/api/dashboards/cards/widgets/sort-probe'.($query === '' ? '' : "?{$query}"));
}

it('hands rows() the column and direction it was asked for, descending by default', function () {
    probe()->assertOk();
    expect([SortProbe::$seenKey, SortProbe::$seenDirection])->toBe([null, 'desc']);

    probe('sort=n&direction=asc')->assertOk();
    expect([SortProbe::$seenKey, SortProbe::$seenDirection])->toBe(['n', 'asc']);

    probe('sort=n')->assertOk();
    expect([SortProbe::$seenKey, SortProbe::$seenDirection])->toBe(['n', 'desc']);
});

it('answers 422 and never runs rows() for a column that is not sortable, an unknown one or a bad direction', function (string $query, string $field) {
    probe($query)->assertUnprocessable()->assertJsonValidationErrors([$field]);

    expect(SortProbe::$calls)->toBe(0);
})->with([
    'a column that is not sortable' => ['sort=name', 'sort'],
    'a column marked sortable false' => ['sort=plain', 'sort'],
    'an unknown column' => ['sort=bogus', 'sort'],
    'a direction that is neither' => ['sort=n&direction=sideways', 'direction'],
    'a direction alone' => ['direction=sideways', 'direction'],
]);

it('sends sortable and summary with the columns and sums the numbers of the rows it sends', function () {
    $value = probe()->assertOk()->json('value');

    expect($value['columns'])->toBe([
        ['key' => 'name', 'label' => 'Name'],
        ['key' => 'n', 'label' => 'N', 'align' => 'right', 'sortable' => true, 'summary' => 'sum', 'prefix' => '$', 'format' => '.00'],
        ['key' => 'plain', 'label' => 'Plain', 'sortable' => false],
    ])->and($value['summary'])->toBe(['n' => 3.5]);
});

it('sums only the rows after the 100 row cut', function () {
    SortProbe::$rows = array_map(fn (int $n) => ['name' => "r{$n}", 'n' => 1], range(1, 150));

    expect(probe()->assertOk()->json('value.summary'))->toBe(['n' => 100]);
});

it('sends no summary for a table with no summary column', function () {
    SortProbe::$columns = [['key' => 'name', 'label' => 'Name'], ['key' => 'n', 'label' => 'N', 'sortable' => true]];

    expect(probe()->assertOk()->json('value'))->not->toHaveKey('summary');
});

it('sends no summary for metric rows, even under a summary column', function () {
    SortProbe::$rows = [MetricTableRow::make()->title('Ada')];

    expect(probe()->assertOk()->json('value'))->not->toHaveKey('summary');
});

it('refuses a summary other than sum, naming the card', function () {
    SortProbe::$columns = [['key' => 'n', 'label' => 'N', 'summary' => 'avg']];

    expect(fn () => (new SortProbe)->calculate(LatheRequest::create('/')))->toThrow(LogicException::class, SortProbe::class);
});

it('keeps one entry for a sort and a different one for another', function () {
    probe('sort=n&direction=desc')->assertOk();
    probe('sort=n&direction=asc')->assertOk();
    expect(SortProbe::$calls)->toBe(2);

    probe('sort=n&direction=desc')->assertOk();
    probe('sort=n&direction=asc')->assertOk();
    expect(SortProbe::$calls)->toBe(2);
});

/**
 * The ordering customers' order counts and dollars in the 30-day range, ordered the way a sort asks: counted here, not by the card.
 *
 * @return list<array{customer: string, orders: int, spent: float}>
 */
function topFive(string $by, string $direction, ?string $country = null): array
{
    $since = CarbonImmutable::now()->startOfDay()->subDays(29);
    $rows = Customer::query()
        ->when($country !== null, fn ($query) => $query->where('country', $country))
        ->get()
        ->map(function (Customer $customer) use ($since) {
            $orders = Order::where('customer_id', $customer->id)->where('placed_at', '>=', $since);

            return ['id' => $customer->id, 'customer' => $customer->name, 'orders' => $orders->count(), 'spent' => $orders->sum('total_cents') / 100];
        })
        ->filter(fn (array $row) => $row['orders'] > 0)
        ->all();

    usort($rows, fn (array $a, array $b) => ($direction === 'desc' ? $b[$by] <=> $a[$by] : $a[$by] <=> $b[$by]) ?: $a['id'] <=> $b['id']);

    return array_map(fn (array $row) => ['customer' => $row['customer'], 'orders' => $row['orders'], 'spent' => $row['spent']], array_slice($rows, 0, 5));
}

function spenders(string $query = ''): array
{
    return test()->getJson('/lathe/api/dashboards/main/widgets/biggest-spenders?range=30'.($query === '' ? '' : "&{$query}"))->assertOk()->json('value');
}

it('orders Top customers by the Orders column, either way', function (string $direction) {
    $value = spenders("sort=orders&direction={$direction}");
    $expected = topFive('orders', $direction);

    // The two directions must differ, or the test could not tell them apart.
    expect(topFive('orders', 'desc'))->not->toBe(topFive('orders', 'asc'))
        ->and(array_column($value['rows'], 'customer'))->toBe(array_column($expected, 'customer'))
        ->and(array_column($value['rows'], 'orders'))->toBe(array_column($expected, 'orders'));
})->with(['desc', 'asc']);

it('orders Top customers by Spent, either way', function (string $direction) {
    $value = spenders("sort=spent&direction={$direction}");
    $expected = topFive('spent', $direction);

    expect(array_column($value['rows'], 'customer'))->toBe(array_column($expected, 'customer'));
})->with(['desc', 'asc']);

it('keeps the order by Spent when no sort is asked for', function () {
    expect(array_column(spenders()['rows'], 'customer'))->toBe(array_column(topFive('spent', 'desc'), 'customer'));
});

it('sends Orders and Spent as sortable, Spent summed, and the total in dollars', function () {
    $value = spenders();

    expect($value['columns'])->toBe([
        ['key' => 'customer', 'label' => 'Customer'],
        ['key' => 'orders', 'label' => 'Orders', 'align' => 'right', 'sortable' => true],
        ['key' => 'spent', 'label' => 'Spent', 'align' => 'right', 'sortable' => true, 'summary' => 'sum', 'prefix' => '$', 'format' => '.00'],
    ])->and($value['summary']['spent'])->toEqualWithDelta(array_sum(array_column($value['rows'], 'spent')), 0.001)
        ->and($value['summary']['spent'])->toEqualWithDelta(array_sum(array_column(topFive('spent', 'desc'), 'spent')), 0.001)
        ->and($value['rows'][0]['spent'])->toBeNumeric()->not->toBeString();
});

it('follows the dashboard filters under a sort, and totals the rows it shows', function () {
    $value = spenders('sort=orders&direction=desc&dashboard[country]=US');
    $expected = topFive('orders', 'desc', 'US');

    expect(array_column($value['rows'], 'customer'))->toBe(array_column($expected, 'customer'))
        ->and($value['summary']['spent'])->toEqualWithDelta(array_sum(array_column($expected, 'spent')), 0.001);

    foreach ($value['rows'] as $row) {
        expect(Customer::where('name', $row['customer'])->value('country'))->toBe('US');
    }
});

it('refuses a sort on the Customer column of Top customers', function () {
    test()->getJson('/lathe/api/dashboards/main/widgets/biggest-spenders?range=30&sort=customer')->assertUnprocessable();
});

it('downloads the Top customers rows in the sort asked for, with no Total row', function () {
    $csv = (string) test()->get('/lathe/api/dashboards/main/widgets/biggest-spenders/csv?range=30&sort=orders&direction=asc')->assertOk()->getContent();
    $lines = explode("\r\n", rtrim($csv, "\r\n"));
    $expected = topFive('orders', 'asc');

    expect($lines)->toHaveCount(6)
        ->and($lines[0])->toBe('customer,orders,spent')
        ->and(array_map(fn (string $line) => explode(',', $line)[0], array_slice($lines, 1)))->toBe(array_column($expected, 'customer'));
});
