<?php

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Lathe\Auth\ResourceAuthorization;
use Lathe\Exceptions\InvalidConfigurationException;
use Lathe\Field\Field;
use Lathe\Groups\Group;
use Lathe\Http\Middleware\HandleInertiaRequests;
use Lathe\Http\Payloads\IndexPayload;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Resources\ResourceRegistry;
use Lathe\Summaries\Summary;
use Workbench\App\Lathe\Resources\Order as OrderResource;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Factories\UserFactory;
use Workbench\Database\Seeders\DemoSeeder;

class GroupThing extends Model
{
    protected $table = 'group_things';

    protected $guarded = [];

    public $timestamps = false;

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return ['day' => 'date'];
    }
}

class GroupThings extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(GroupThing::class);
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::make('Quantity')->summarize(Summary::sum())];
    }

    public function groups(LatheRequest $request): array
    {
        return [Group::make('tier'), Group::make('day')->date()];
    }
}

class MenulessGroupedOrders extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->groupMenu(false);
    }
}

class DefaultGroupedOrders extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->defaultGroup('status');
    }
}

class CountryGroupedOrders extends OrderResource
{
    public function groups(LatheRequest $request): array
    {
        return [Group::make('customer.country')];
    }
}

class CustomTitleOrders extends OrderResource
{
    public function groups(LatheRequest $request): array
    {
        return [Group::make('status')->titlePrefixedWithLabel()->titleUsing(fn (Model $order) => strtoupper($order->getAttribute('status')).'!')];
    }
}

class HiddenStatusOrders extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->board(null);
    }

    public function fieldsForIndex(LatheRequest $request): array
    {
        return [Field::text('Number'), Field::select('Status')->options(['paid' => 'Paid'])->inline()->hideFromIndex()];
    }
}

class ItemGroupedOrders extends OrderResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false);
    }

    public function groups(LatheRequest $request): array
    {
        return [Group::make('items.quantity')];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    Gate::define('viewLathe', fn (User $user) => $user->email === 'admin@lathephp.com');
});

/**
 * @return array<string, string>
 */
function groupPartial(): array
{
    return [
        'X-Inertia' => 'true',
        'X-Inertia-Partial-Component' => 'Resources/Index',
        'X-Inertia-Partial-Data' => 'count,tabCounts,summaries',
        'X-Inertia-Version' => (string) app(HandleInertiaRequests::class)->version(request()),
    ];
}

function groupCents(int|string $cents): string
{
    return '$'.number_format((int) $cents / 100, 2);
}

function actAsGroupAdmin(): void
{
    test()->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
}

/**
 * The SQL and bindings of every query a callback ran.
 *
 * @return list<array{sql: string, bindings: list<mixed>}>
 */
function groupQueriesDuring(Closure $callback): array
{
    $queries = [];
    DB::listen(function ($event) use (&$queries) {
        $queries[] = ['sql' => str_replace(['"', '`'], '', $event->sql), 'bindings' => array_values($event->bindings)];
    });
    $callback();

    return $queries;
}

/**
 * @param  array<string, string>  $query
 */
function groupRequest(array $query): LatheRequest
{
    return LatheRequest::createFrom(Request::create('/lathe/api/resources/things', 'GET', $query));
}

/**
 * @param  class-string<resource>  $class
 * @param  array<string, string>  $query
 * @return array{payload: array<string, mixed>, summaries: array<string, mixed>|null}
 */
function groupPayload(string $class, array $query): array
{
    $payload = new IndexPayload(groupRequest($query), app(ResourceAuthorization::class));

    return ['payload' => $payload->build($class), 'summaries' => $payload->summaries($class)];
}

function groupThings(): void
{
    Schema::create('group_things', function (Blueprint $table) {
        $table->id();
        $table->string('tier')->nullable();
        $table->date('day');
        $table->integer('quantity');
    });
    DB::table('group_things')->insert([
        ['tier' => 'gold', 'day' => '2026-03-08', 'quantity' => 1],
        ['tier' => null, 'day' => '2026-03-08', 'quantity' => 2],
        ['tier' => null, 'day' => '2026-03-09', 'quantity' => 4],
        ['tier' => 'gold', 'day' => '2026-03-09', 'quantity' => 8],
    ]);
}

it('heads a group on a field with options by the option label, keyed by the raw value', function () {
    $customer = Customer::create(['name' => 'Ann', 'email' => 'ann@example.com']);
    UserFactory::new()->create(['email' => 'admin@lathephp.com']);

    foreach (['pending', 'paid', 'shipped', 'cancelled'] as $i => $status) {
        Order::create(['customer_id' => $customer->id, 'number' => "ORD-{$i}", 'status' => $status, 'total_cents' => 100, 'placed_at' => '2026-03-08 10:00:00']);
    }

    actAsGroupAdmin();
    $rows = collect($this->getJson('/lathe/api/resources/orders?group=status&sort=number')->assertOk()->json('table.rows'));

    expect($rows->pluck('group.title')->all())->toBe(['Status: Pending', 'Status: Paid', 'Status: Shipped', 'Status: Cancelled'])
        ->and($rows->pluck('group.key')->all())->toBe(['pending', 'paid', 'shipped', 'cancelled']);
});

it('heads a group on a field with options hidden from the index by its label', function () {
    $customer = Customer::create(['name' => 'Ann', 'email' => 'ann@example.com']);
    UserFactory::new()->create(['email' => 'admin@lathephp.com']);
    Order::create(['customer_id' => $customer->id, 'number' => 'ORD-1', 'status' => 'paid', 'total_cents' => 100, 'placed_at' => '2026-03-08 10:00:00']);

    actAsGroupAdmin();
    $payload = groupPayload(HiddenStatusOrders::class, ['group' => 'status'])['payload'];

    expect($payload['table']['rows'][0]['group']['title'])->toBe('Status: Paid');
});

it('keeps the raw value, and the dash for null, on a group with no options', function () {
    groupThings();

    $payload = groupPayload(GroupThings::class, ['group' => 'tier'])['payload'];

    expect(collect($payload['table']['rows'])->pluck('group.title')->sort()->values()->all())->toBe(['gold', 'gold', '—', '—']);
});

it('lets titleUsing win over the option label', function () {
    $customer = Customer::create(['name' => 'Ann', 'email' => 'ann@example.com']);
    UserFactory::new()->create(['email' => 'admin@lathephp.com']);
    Order::create(['customer_id' => $customer->id, 'number' => 'ORD-1', 'status' => 'paid', 'total_cents' => 100, 'placed_at' => '2026-03-08 10:00:00']);

    actAsGroupAdmin();
    $payload = groupPayload(CustomTitleOrders::class, ['group' => 'status'])['payload'];

    expect($payload['table']['rows'][0]['group'])->toBe(['key' => 'paid', 'title' => 'Status: PAID!', 'description' => null]);
});

/** Orders' Status group order, the order an order moves through. */
const ORDER_STATUS_RANK = "case status when 'pending' then 1 when 'paid' then 2 when 'shipped' then 3 else 4 end";

it('orders by status descending, then the sort, under "Status: paid" headers with one subtotal query', function () {
    app(DemoSeeder::class)->forOrders(40)->run();
    actAsGroupAdmin();

    $json = $this->getJson('/lathe/api/resources/orders?group=status:desc&sort=-total_cents&per_page=50')->assertOk()->json();
    $rows = collect($json['table']['rows']);
    $expected = DB::table('orders')->orderByRaw(ORDER_STATUS_RANK.' desc')->orderByDesc('total_cents')->orderByDesc('id')->pluck('id')->all();

    expect($rows->pluck('id')->all())->toBe($expected)
        ->and($rows->pluck('group.title')->unique()->values()->all())->toBe(['Status: Cancelled', 'Status: Shipped', 'Status: Paid', 'Status: Pending'])
        ->and($rows->pluck('group.key')->unique()->values()->all())->toBe(['cancelled', 'shipped', 'paid', 'pending'])
        ->and($json['groups'])->toBe([
            'available' => [['id' => 'status', 'label' => 'Status'], ['id' => 'placed', 'label' => 'Placed']],
            'active' => ['id' => 'status', 'direction' => 'desc', 'collapsible' => true],
        ]);

    $summaries = null;
    $queries = groupQueriesDuring(function () use (&$summaries) {
        $summaries = $this->get('/lathe/resources/orders?group=status:desc&sort=-total_cents&per_page=50', groupPartial())->assertOk()->json('props.summaries');
    });

    foreach (['shipped', 'pending', 'paid', 'cancelled'] as $status) {
        expect($summaries['groups'][$status])->toBe(['total_cents' => [['label' => 'Revenue', 'value' => groupCents((int) DB::table('orders')->where('status', $status)->sum('total_cents'))]]]);
    }

    expect($summaries['groups'])->toHaveCount(4)
        ->and(array_filter($queries, fn (array $query) => str_contains($query['sql'], 'group by')))->toHaveCount(1);
});

it("orders Orders' Status groups Pending, Paid, Shipped, Cancelled, each newest Placed first", function () {
    app(DemoSeeder::class)->forOrders(40)->run();
    actAsGroupAdmin();

    $json = $this->getJson('/lathe/api/resources/orders?group=status:asc&per_page=50')->assertOk()->json();
    $rows = collect($json['table']['rows']);
    $expected = DB::table('orders')->orderByRaw(ORDER_STATUS_RANK.' asc')->orderByDesc('placed_at')->orderByDesc('id')->pluck('id')->all();

    expect($rows->pluck('group.key')->unique()->values()->all())->toBe(['pending', 'paid', 'shipped', 'cancelled'])
        ->and($rows->pluck('id')->all())->toBe($expected);

    $summaries = $this->get('/lathe/resources/orders?group=status:asc&per_page=50', groupPartial())->assertOk()->json('props.summaries');
    $pending = $rows->where('group.key', 'pending')->pluck('id')->all();

    expect($summaries['groups']['pending'])->toBe(['total_cents' => [['label' => 'Revenue', 'value' => groupCents((int) DB::table('orders')->whereIn('id', $pending)->sum('total_cents'))]]]);
});

it('hands orderUsing the query and the direction, and keeps the join of a relation group', function () {
    app(DemoSeeder::class)->forOrders(10)->run();
    $resource = new class extends OrderResource
    {
        /** @var list<string> */
        public static array $seen = [];

        public function groups(LatheRequest $request): array
        {
            return [Group::make('customer.country')->orderUsing(function ($query, string $direction) {
                self::$seen[] = $direction;
                $query->orderBy('customers.name', $direction);
            })];
        }
    };

    $sql = groupQueriesDuring(fn () => (new ResourceQuery($resource, groupRequest(['group' => 'customer.country:desc'])))->rows())[0]['sql'];

    expect($resource::$seen)->toBe(['desc'])
        ->and($sql)->toContain('left join customers on orders.customer_id = customers.id')
        ->and($sql)->toContain('order by customers.name desc, orders.placed_at desc, orders.id desc');
});

it('limits the subtotal query to the group keys on the page', function () {
    $this->seed(DemoSeeder::class);
    actAsGroupAdmin();

    $queries = [];
    $summaries = null;
    $queries = groupQueriesDuring(function () use (&$summaries) {
        $summaries = $this->get('/lathe/resources/orders?group=status:desc', groupPartial())->assertOk()->json('props.summaries');
    });
    $grouped = array_values(array_filter($queries, fn (array $query) => str_contains($query['sql'], 'group by')));

    // Status descending opens on the cancelled orders, which fill the first page.
    expect(array_keys($summaries['groups']))->toBe(['cancelled'])
        ->and($summaries['groups']['cancelled']['total_cents'][0]['value'])->toBe(groupCents((int) DB::table('orders')->where('status', 'cancelled')->sum('total_cents')))
        ->and($grouped)->toHaveCount(1)
        ->and($grouped[0]['bindings'])->toBe(['cancelled']);
});

it('lets group=_none override the default group', function () {
    app(DemoSeeder::class)->forOrders(40)->run();

    $default = new ResourceQuery(DefaultGroupedOrders::make(), groupRequest([]));
    $none = new ResourceQuery(DefaultGroupedOrders::make(), groupRequest(['group' => '_none']));

    expect($default->activeGroup()['group']->id())->toBe('status')
        ->and($default->rows()->first()?->getAttribute('status'))->toBe('pending')
        ->and($none->activeGroup())->toBeNull()
        ->and($none->rows()->first()?->getKey())->toBe(DB::table('orders')->max('id'));
});

it('offers no Group menu with groupMenu(false), and still groups by the URL', function () {
    app(DemoSeeder::class)->forOrders(40)->run();

    $none = groupPayload(MenulessGroupedOrders::class, [])['payload'];
    $status = groupPayload(MenulessGroupedOrders::class, ['group' => 'status:asc'])['payload'];
    $off = groupPayload(MenulessGroupedOrders::class, ['group' => '_none'])['payload'];

    expect($none['groups'])->toBe(['available' => [], 'active' => null])
        ->and($status['groups']['available'])->toBe([])
        ->and($status['groups']['active'])->toBe(['id' => 'status', 'direction' => 'asc', 'collapsible' => true])
        ->and($status['table']['rows'][0]['group']['key'])->toBe('pending')
        ->and($off['groups']['active'])->toBeNull()
        ->and(array_column($off['table']['rows'], 'group'))->toBe([])
        // Orders itself keeps its menu.
        ->and(array_column(groupPayload(OrderResource::class, [])['payload']['groups']['available'], 'id'))->toBe(['status', 'placed']);
});

it('answers 422 for an unknown group id or direction', function (string $group) {
    app(DemoSeeder::class)->forOrders(40)->run();
    actAsGroupAdmin();

    $this->getJson('/lathe/api/resources/orders?'.$group)->assertUnprocessable()->assertJsonValidationErrors(['group']);
})->with(['group=nope', 'group=status:up', 'group=status:desc:asc', 'group[]=status']);

it('puts a null key under __lathe_null__ on the rows and the subtotals', function () {
    groupThings();

    ['payload' => $payload, 'summaries' => $summaries] = groupPayload(GroupThings::class, ['group' => 'tier']);

    expect(collect($payload['table']['rows'])->pluck('group.key')->sort()->values()->all())->toBe(['__lathe_null__', '__lathe_null__', 'gold', 'gold'])
        ->and($summaries['groups'])->toEqual([
            '__lathe_null__' => ['quantity' => [['label' => 'Sum', 'value' => '6']]],
            'gold' => ['quantity' => [['label' => 'Sum', 'value' => '9']]],
        ]);
});

it('buckets a date column by day', function () {
    groupThings();

    ['payload' => $payload, 'summaries' => $summaries] = groupPayload(GroupThings::class, ['group' => 'day:desc']);

    expect(array_column(array_column($payload['table']['rows'], 'group'), 'key'))->toBe(['2026-03-09', '2026-03-09', '2026-03-08', '2026-03-08'])
        // The title names the day as the panel writes a date, not the key.
        ->and(array_column(array_column($payload['table']['rows'], 'group'), 'title'))->toBe(['Mar 9, 2026', 'Mar 9, 2026', 'Mar 8, 2026', 'Mar 8, 2026'])
        ->and($summaries['groups'])->toEqual([
            '2026-03-09' => ['quantity' => [['label' => 'Sum', 'value' => '12']]],
            '2026-03-08' => ['quantity' => [['label' => 'Sum', 'value' => '3']]],
        ]);
});

it('groups a datetime column by the user\'s local day', function (string $zone, array $keys, array $totals) {
    Lathe::userTimezone(fn () => $zone);
    $customer = Customer::create(['name' => 'Ann', 'email' => 'ann@example.com']);
    UserFactory::new()->create(['email' => 'admin@lathephp.com']);

    foreach ([['ORD-1', '2026-03-08 23:30:00', 100], ['ORD-2', '2026-03-08 03:00:00', 20], ['ORD-3', '2026-03-09 05:00:00', 3]] as [$number, $placed, $cents]) {
        Order::create(['customer_id' => $customer->id, 'number' => $number, 'status' => 'paid', 'total_cents' => $cents, 'placed_at' => $placed]);
    }

    actAsGroupAdmin();
    $rows = $this->getJson('/lathe/api/resources/orders?group=placed&sort=number')->assertOk()->json('table.rows');
    $summaries = $this->get('/lathe/resources/orders?group=placed&sort=number', groupPartial())->assertOk()->json('props.summaries');

    expect(array_column(array_column($rows, 'group'), 'key'))->toBe($keys)
        ->and(array_map(fn (array $group) => $group['total_cents'][0]['value'], $summaries['groups']))->toBe($totals);
})->with([
    'UTC' => ['UTC', ['2026-03-08', '2026-03-08', '2026-03-09'], ['2026-03-08' => '$1.20', '2026-03-09' => '$0.03']],
    'Pacific/Kiritimati' => ['Pacific/Kiritimati', ['2026-03-08', '2026-03-09', '2026-03-09'], ['2026-03-08' => '$0.20', '2026-03-09' => '$1.03']],
    'America/New_York' => ['America/New_York', ['2026-03-07', '2026-03-08', '2026-03-09'], ['2026-03-07' => '$0.20', '2026-03-08' => '$1.00', '2026-03-09' => '$0.03']],
]);

it('groups and filters an order on a Dhaka app on the day the app stored it', function () {
    appTimezone('Asia/Dhaka');
    Lathe::userTimezone(fn () => 'Asia/Dhaka');
    $customer = Customer::create(['name' => 'Ann', 'email' => 'ann@example.com']);
    UserFactory::new()->create(['email' => 'admin@lathephp.com']);
    Order::create(['customer_id' => $customer->id, 'number' => 'ORD-1', 'status' => 'paid', 'total_cents' => 100, 'placed_at' => '2026-11-11 23:30:00']);
    Order::create(['customer_id' => $customer->id, 'number' => 'ORD-2', 'status' => 'paid', 'total_cents' => 20, 'placed_at' => '2026-11-12 00:30:00']);

    actAsGroupAdmin();
    $rows = $this->getJson('/lathe/api/resources/orders?group=placed&sort=number')->assertOk()->json('table.rows');
    $summaries = $this->get('/lathe/resources/orders?group=placed&sort=number', groupPartial())->assertOk()->json('props.summaries');
    $placedOn = fn (string $day) => array_column($this->getJson('/lathe/api/resources/orders?'.http_build_query(['filter' => ['placed' => ['from' => $day, 'to' => $day]]]))->assertOk()->json('table.rows'), 'title');

    expect(array_column(array_column($rows, 'group'), 'key'))->toBe(['2026-11-11', '2026-11-12'])
        ->and(array_map(fn (array $group) => $group['total_cents'][0]['value'], $summaries['groups']))->toBe(['2026-11-11' => '$1.00', '2026-11-12' => '$0.20'])
        ->and($placedOn('2026-11-11'))->toBe(['ORD-1'])
        ->and($placedOn('2026-11-12'))->toBe(['ORD-2']);
});

it('joins a to-one relation group like a relation sort', function () {
    app(DemoSeeder::class)->forOrders(40)->run();

    $query = new ResourceQuery(CountryGroupedOrders::make(), groupRequest(['group' => 'customer.country']));
    $rows = null;
    $queries = groupQueriesDuring(function () use ($query, &$rows) {
        $rows = $query->rows();
    });
    $sql = $queries[0]['sql'];
    $group = $query->activeGroup()['group'];
    $expected = DB::table('orders')->leftJoin('customers', 'orders.customer_id', '=', 'customers.id')
        ->orderBy('customers.country')->orderByDesc('orders.placed_at')->orderByDesc('orders.id')->limit(25)->pluck('orders.id')->all();

    // The model's own columns and the items Orders counts for its Total tooltip, none of the customer's.
    expect($sql)->toContain('select orders.*, (select count(*) from order_items where orders.id = order_items.order_id) as items_count from orders left join customers on orders.customer_id = customers.id')
        // Inside each group the rows keep Orders' default sort, Placed newest first.
        ->and($sql)->toContain('order by customers.country asc, orders.placed_at desc, orders.id desc')
        ->and($rows->modelKeys())->toBe($expected)
        ->and($group->keyFor($rows->first()))->toBe(Customer::findOrFail($rows->first()->getAttribute('customer_id'))->country);
});

it('fails the manifest naming the Resource for a group on a to-many relation', function () {
    app(ResourceRegistry::class)->register(ItemGroupedOrders::class);

    expect(fn () => Lathe::resources()->manifest())->toThrow(InvalidConfigurationException::class, ItemGroupedOrders::class);
});

it('buckets a date cast with a format by its stored day, as a date cast', function (string $cast, bool $local) {
    $model = new class extends Model
    {
        public static string $placedCast = 'date';

        public function getCasts(): array
        {
            return ['placed_at' => self::$placedCast];
        }
    };
    $model::$placedCast = $cast;

    expect(Group::make('placed_at')->date()->bucketsLocalDay($model))->toBe($local);
})->with([['date', false], ['date:Y-m-d', false], ['immutable_date:Y-m-d', false], ['datetime', true], ['datetime:Y-m-d H:i', true]]);
