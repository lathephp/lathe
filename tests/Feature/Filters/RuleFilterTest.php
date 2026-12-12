<?php

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;
use Lathe\Filters\RuleFilter;
use Lathe\Filters\Rules\Constraint;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Lathe\Filters\ProductRules;
use Workbench\App\Models\Category;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Factories\UserFactory;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    Gate::define('viewLathe', fn (User $user) => $user->email === 'admin@lathephp.com');
    $this->actingAs(UserFactory::new()->create(['email' => 'admin@lathephp.com']));

    $lighting = Category::forceCreate(['name' => 'Lighting']);
    $product = fn (string $name, string $sku, int $cents, ?string $released) => Product::forceCreate([
        'category_id' => $lighting->id,
        'name' => $name,
        'sku' => $sku,
        'price_cents' => $cents,
        'released_on' => $released,
    ])->id;

    $this->products = [
        'Desk lamp' => $product('Desk lamp', 'LAMP-1', 6000, '2026-01-15'),
        'Floor Lamp' => $product('Floor Lamp', 'LAMP-2', 4000, '2026-04-02'),
        'Desk chair' => $product('Desk chair', 'CHAIR-1', 9000, null),
    ];
});

/**
 * The names of the products a rules value lists, in name order.
 *
 * @param  array<string, mixed>  $rules
 * @return list<string>
 */
function ruleNames(array $rules): array
{
    $rows = test()->getJson('/lathe/api/resources/products?sort=name&filter[rules]='.urlencode(json_encode($rules)))
        ->assertOk()
        ->json('table.rows');

    return array_map(fn (array $row) => $row['title'], $rows);
}

function rule(string $key, string $op, string|array|null $value = null): array
{
    return ['key' => $key, 'op' => $op, ...($value === null ? [] : ['value' => $value])];
}

it('lists only the rows every rule joined with AND takes, whatever the case', function () {
    expect(ruleNames(['join' => 'and', 'rules' => [rule('name', 'contains', 'lamp'), rule('price_cents', 'gt', '50')]]))->toBe(['Desk lamp'])
        ->and(ruleNames(['join' => 'and', 'rules' => [rule('name', 'contains', 'LAMP')]]))->toBe(['Desk lamp', 'Floor Lamp']);
});

it('lists the products released between two dates, both included', function () {
    expect(ruleNames(['join' => 'and', 'rules' => [rule('released_on', 'between', ['2026-01-01', '2026-03-31'])]]))->toBe(['Desk lamp'])
        ->and(ruleNames(['join' => 'and', 'rules' => [rule('released_on', 'between', ['2026-01-15', '2026-04-02'])]]))->toBe(['Desk lamp', 'Floor Lamp']);
});

it('takes each operator of a text, number and date constraint', function (array $rule, array $names) {
    expect(ruleNames(['join' => 'and', 'rules' => [$rule]]))->toBe($names);
})->with([
    'text does not contain, nulls kept' => [rule('name', 'not_contains', 'lamp'), ['Desk chair']],
    'text is, ignoring case' => [rule('name', 'is', 'floor lamp'), ['Floor Lamp']],
    'text starts with' => [rule('name', 'starts_with', 'desk'), ['Desk chair', 'Desk lamp']],
    'text ends with' => [rule('name', 'ends_with', 'LAMP'), ['Desk lamp', 'Floor Lamp']],
    'a wildcard matches itself' => [rule('name', 'contains', '%'), []],
    'number is, in major units' => [rule('price_cents', 'is', '40'), ['Floor Lamp']],
    'number less than' => [rule('price_cents', 'lt', '60'), ['Floor Lamp']],
    'number between, both included' => [rule('price_cents', 'between', ['40', '60.00']), ['Desk lamp', 'Floor Lamp']],
    'number is empty' => [rule('price_cents', 'empty'), []],
    'date is' => [rule('released_on', 'is', '2026-04-02'), ['Floor Lamp']],
    'date before' => [rule('released_on', 'before', '2026-04-02'), ['Desk lamp']],
    'date after' => [rule('released_on', 'after', '2026-01-15'), ['Floor Lamp']],
    'date is empty' => [rule('released_on', 'empty'), ['Desk chair']],
]);

it('lists the products with no SKU for SKU is empty', function () {
    Product::query()->whereKey($this->products['Desk chair'])->update(['sku' => '']);

    expect(ruleNames(['join' => 'and', 'rules' => [rule('sku', 'empty')]]))->toBe(['Desk chair']);
});

it('answers 422 for a rule outside the declared ones and lists nothing new', function (mixed $value) {
    $this->getJson('/lathe/api/resources/products?filter[rules]='.urlencode(is_string($value) ? $value : json_encode($value)))
        ->assertUnprocessable()
        ->assertJsonPath('errors.filter.0', 'The rules filter value is not valid.')
        ->assertJsonMissingPath('table');
})->with([
    'a number that is not one' => [['join' => 'and', 'rules' => [rule('price_cents', 'gt', 'abc')]]],
    'a date that is not one' => [['join' => 'and', 'rules' => [rule('released_on', 'after', '2026-13-01')]]],
    'an undeclared column' => [['join' => 'and', 'rules' => [rule('password', 'is', 'x')]]],
    'an operator of another type' => [['join' => 'and', 'rules' => [rule('price_cents', 'starts_with', '5')]]],
    'an unknown operator' => [['join' => 'and', 'rules' => [rule('name', 'like', '%')]]],
    'a between with one side' => [['join' => 'and', 'rules' => [rule('price_cents', 'between', ['40'])]]],
    'a value on is empty' => [['join' => 'and', 'rules' => [rule('sku', 'empty', 'x')]]],
    'a text with no value' => [['join' => 'and', 'rules' => [rule('name', 'contains')]]],
    'a key it does not read' => [['join' => 'and', 'rules' => [[...rule('name', 'is', 'x'), 'column' => 'password']]]],
    'a join that is neither' => [['join' => 'xor', 'rules' => [rule('name', 'is', 'x')]]],
    'no rules' => [['join' => 'and', 'rules' => []]],
    'twenty-one rules' => [['join' => 'and', 'rules' => array_fill(0, 21, rule('name', 'contains', 'a'))]],
    'text that is not JSON' => ['name contains lamp'],
    'a map in place of the string' => [['join' => 'and']],
]);

it('returns the rules as one canonical string, which it takes again unchanged', function () {
    $filter = new ProductRules;
    $request = app(LatheRequest::class);
    $value = $filter->normalize($request, json_encode(['rules' => [['value' => 40, 'op' => 'gt', 'key' => 'price_cents'], rule('sku', 'empty')], 'join' => 'and']), false);

    expect($value)->toBe('{"join":"and","rules":[{"key":"price_cents","op":"gt","value":"40"},{"key":"sku","op":"empty"}]}')
        ->and($filter->normalize($request, $value, false))->toBe($value);
});

it('takes a select and a boolean constraint', function (array $rule, array $names) {
    Schema::create('gadgets', function (Blueprint $table) {
        $table->id();
        $table->string('name');
        $table->string('colour')->nullable();
        $table->boolean('featured');
    });
    $gadget = new class extends Model
    {
        protected $table = 'gadgets';

        public $timestamps = false;

        protected $guarded = [];
    };
    $gadget->newQuery()->insert([
        ['name' => 'Red featured', 'colour' => 'red', 'featured' => true],
        ['name' => 'Blue', 'colour' => 'blue', 'featured' => false],
        ['name' => 'Plain', 'colour' => null, 'featured' => false],
    ]);
    $filter = new class extends RuleFilter
    {
        public function constraints(LatheRequest $request): array
        {
            return [
                Constraint::select('Colour')->options(['Red' => 'red', 'Blue' => 'blue']),
                Constraint::boolean('Featured'),
            ];
        }
    };
    $request = app(LatheRequest::class);
    $value = $filter->normalize($request, json_encode(['join' => 'and', 'rules' => [$rule]]), false);

    expect($filter->apply($request, $gadget->newQuery(), $value)->orderBy('name')->pluck('name')->all())->toBe($names);
})->with([
    'select is' => [rule('colour', 'is', 'red'), ['Red featured']],
    'select is not, nulls kept' => [rule('colour', 'is_not', 'red'), ['Blue', 'Plain']],
    'select is empty' => [rule('colour', 'empty'), ['Plain']],
    'boolean is true' => [rule('featured', 'true'), ['Red featured']],
    'boolean is false' => [rule('featured', 'false'), ['Blue', 'Plain']],
]);

it('refuses a select value outside its options', function () {
    $filter = new class extends RuleFilter
    {
        public function constraints(LatheRequest $request): array
        {
            return [Constraint::select('Colour')->options(['Red' => 'red'])];
        }
    };

    $filter->normalize(app(LatheRequest::class), json_encode(['join' => 'and', 'rules' => [rule('colour', 'is', 'green')]]), false);
})->throws(ValidationException::class);

it('lists the rules filter with its constraints', function () {
    $filters = collect($this->getJson('/lathe/api/resources/products/filters')->assertOk()->json('filters'))->keyBy('key');
    $rules = $filters['rules'];

    expect($rules['component'])->toBe('rule-filter')
        ->and($rules['name'])->toBe('Rules')
        ->and($rules['maxRules'])->toBe(20)
        ->and(array_column($rules['constraints'], 'key'))->toBe(['name', 'sku', 'price_cents', 'released_on', 'category.name'])
        ->and($rules['constraints'][2])->toBe([
            'key' => 'price_cents',
            'label' => 'Price',
            'type' => 'number',
            'operators' => ['is', 'gt', 'lt', 'between', 'empty'],
            'options' => null,
            'currency' => 'USD',
        ]);
});

it('joins rules with OR around a group joined with AND, over a belongsTo column', function () {
    $office = Category::forceCreate(['name' => 'Office']);
    $rules = ['join' => 'or', 'rules' => [
        rule('name', 'contains', 'lamp'),
        ['join' => 'and', 'rules' => [rule('price_cents', 'gt', '50'), rule('category.name', 'is', 'office')]],
    ]];
    $inLighting = ruleNames($rules);
    Product::query()->whereKey($this->products['Desk chair'])->update(['category_id' => $office->id]);

    expect($inLighting)->toBe(['Desk lamp', 'Floor Lamp'])
        ->and(ruleNames($rules))->toBe(['Desk chair', 'Desk lamp', 'Floor Lamp'])
        ->and(ruleNames(['join' => 'and', 'rules' => [rule('category.name', 'not_contains', 'light')]]))->toBe(['Desk chair'])
        ->and(ruleNames(['join' => 'and', 'rules' => [rule('category.name', 'empty')]]))->toBe([]);
});

it('keeps an OR inside the query it narrows', function () {
    $filter = new ProductRules;
    $request = app(LatheRequest::class);
    $value = $filter->normalize($request, json_encode(['join' => 'or', 'rules' => [rule('name', 'contains', 'chair'), rule('name', 'contains', 'lamp')]]), false);
    $scoped = Product::query()->where('price_cents', '<', 5000);

    expect($filter->apply($request, $scoped, $value)->orderBy('name')->pluck('name')->all())->toBe(['Floor Lamp'])
        ->and(ruleNames(['join' => 'or', 'rules' => [rule('name', 'contains', 'chair'), rule('name', 'contains', 'lamp')]]))->toBe(['Desk chair', 'Desk lamp', 'Floor Lamp']);
});

it('keeps an OR inside another filter of the list', function () {
    $rows = test()->getJson('/lathe/api/resources/products?sort=name&filter[price-tier]=budget&filter[rules]='.urlencode(json_encode(['join' => 'or', 'rules' => [rule('name', 'contains', 'chair'), rule('name', 'contains', 'lamp')]])))
        ->assertOk()
        ->json('table.rows');

    expect(array_column($rows, 'title'))->toBe(['Floor Lamp']);
});

it('answers 422 for a group it does not take', function (array $rules) {
    $this->getJson('/lathe/api/resources/products?filter[rules]='.urlencode(json_encode($rules)))
        ->assertUnprocessable()
        ->assertJsonPath('errors.filter.0', 'The rules filter value is not valid.');
})->with([
    'a group in a group' => [['join' => 'and', 'rules' => [['join' => 'or', 'rules' => [['join' => 'and', 'rules' => [rule('name', 'is', 'x')]]]]]]],
    'an empty group' => [['join' => 'and', 'rules' => [['join' => 'or', 'rules' => []]]]],
    'a group with no join' => [['join' => 'and', 'rules' => [['rules' => [rule('name', 'is', 'x')]]]]],
    'twenty-one rules counting a group' => [['join' => 'and', 'rules' => [...array_fill(0, 19, rule('name', 'contains', 'a')), ['join' => 'or', 'rules' => [rule('name', 'contains', 'a'), rule('name', 'contains', 'b')]]]]],
]);

it('writes the chip from the rules', function () {
    $rules = ['join' => 'or', 'rules' => [
        rule('name', 'contains', 'lamp'),
        ['join' => 'and', 'rules' => [rule('price_cents', 'gt', '50'), rule('category.name', 'is', 'Office')]],
    ]];

    $this->getJson('/lathe/api/resources/products?filter[rules]='.urlencode(json_encode($rules)))
        ->assertOk()
        ->assertJsonPath('filters.indications.rules', 'Rules: Name contains lamp or (Price > $50.00 and Category is Office)');
});

it('words each operator in the chip', function (array $rule, string $text) {
    $filter = new class extends RuleFilter
    {
        public function constraints(LatheRequest $request): array
        {
            return [
                Constraint::text('Name'),
                Constraint::number('Price', 'price_cents')->currency('USD')->asMinorUnits(),
                Constraint::number('Stock'),
                Constraint::date('Released', 'released_on'),
                Constraint::select('Status')->options(['Paid' => 'paid']),
                Constraint::boolean('Featured'),
            ];
        }
    };
    $value = $filter->normalize(app(LatheRequest::class), json_encode(['join' => 'and', 'rules' => [$rule]]), false);

    expect($filter->indicate($value))->toBe("Rules: {$text}");
})->with([
    [rule('name', 'not_contains', 'lamp'), 'Name does not contain lamp'],
    [rule('name', 'starts_with', 'A'), 'Name starts with A'],
    [rule('name', 'ends_with', 'z'), 'Name ends with z'],
    [rule('name', 'is', 'Desk'), 'Name is Desk'],
    [rule('name', 'empty'), 'Name is empty'],
    [rule('price_cents', 'is', '40'), 'Price = $40.00'],
    [rule('price_cents', 'lt', '40.5'), 'Price < $40.50'],
    [rule('price_cents', 'between', ['10', '50']), 'Price $10.00 – $50.00'],
    [rule('stock', 'gt', '1200'), 'Stock > 1,200'],
    [rule('released_on', 'before', '2026-01-01'), 'Released before 2026-01-01'],
    [rule('released_on', 'after', '2026-01-01'), 'Released after 2026-01-01'],
    [rule('released_on', 'is', '2026-01-01'), 'Released is 2026-01-01'],
    [rule('released_on', 'between', ['2026-01-01', '2026-03-31']), 'Released 2026-01-01 – 2026-03-31'],
    [rule('status', 'is', 'paid'), 'Status is Paid'],
    [rule('status', 'is_not', 'paid'), 'Status is not Paid'],
    [rule('featured', 'true'), 'Featured is true'],
    [rule('featured', 'false'), 'Featured is false'],
]);

it('restores a saved view of rules with its rows and chip', function () {
    $rules = json_encode(['join' => 'or', 'rules' => [rule('name', 'contains', 'lamp'), rule('price_cents', 'gt', '80')]]);
    $id = $this->postJson('/lathe/api/resources/products/saved-tabs', ['name' => 'Lamps or dear', 'filters' => ['rules' => $rules]])
        ->assertCreated()
        ->json('id');

    $json = $this->getJson("/lathe/api/resources/products?saved_tab={$id}&sort=name")->assertOk()->json();

    expect($json['tabs']['saved'][0]['filters'])->toBe(['rules' => '{"join":"or","rules":[{"key":"name","op":"contains","value":"lamp"},{"key":"price_cents","op":"gt","value":"80"}]}'])
        ->and($json['tabs']['saved'][0]['stale'])->toBeFalse()
        ->and(array_column($json['table']['rows'], 'title'))->toBe(['Desk chair', 'Desk lamp', 'Floor Lamp'])
        ->and($json['filters']['indications'])->toBe(['rules' => 'Rules: Name contains lamp or Price > $80.00']);
});

it('refuses to save a view of rules outside the declared ones', function () {
    $this->postJson('/lathe/api/resources/products/saved-tabs', ['name' => 'Forged', 'filters' => ['rules' => json_encode(['join' => 'and', 'rules' => [rule('password', 'is', 'x')]])]])
        ->assertUnprocessable();
});

it('exports only the rows the rules list', function () {
    $rules = json_encode(['join' => 'and', 'rules' => [rule('name', 'contains', 'lamp')]]);
    $url = $this->postJson('/lathe/api/resources/products/action', [
        'action' => 'export',
        'selection' => ['mode' => 'all', 'filters' => ['rules' => $rules]],
        'fields' => ['filename' => 'products'],
    ])->assertOk()->json('result.effect.url');
    $content = (string) $this->get($url)->assertOk()->streamedContent();
    $lines = explode("\n", trim(str_starts_with($content, "\xEF\xBB\xBF") ? substr($content, 3) : $content));
    $names = array_map(fn (string $line) => str_getcsv($line, ',', '"', '')[0], array_slice($lines, 1));

    sort($names);

    expect($names)->toBe(['Desk lamp', 'Floor Lamp']);
});

it('answers 422 for a number its column cannot hold', function (string $value) {
    $this->getJson('/lathe/api/resources/products?filter[rules]='.urlencode(json_encode(['join' => 'and', 'rules' => [rule('price_cents', 'gt', $value)]])))
        ->assertUnprocessable()
        ->assertJsonPath('errors.filter.0', 'The rules filter value is not valid.');
})->with([
    'a third decimal place' => ['19.999'],
    'past the integer range once scaled' => ['30000000'],
    'past every integer' => ['100000000000000000'],
    'below the integer range once scaled' => ['-30000000'],
]);

it('takes only whole numbers on a number in the units its column holds', function () {
    $filter = new class extends RuleFilter
    {
        public function constraints(LatheRequest $request): array
        {
            return [Constraint::number('Stock')];
        }
    };
    $request = app(LatheRequest::class);

    expect($filter->normalize($request, json_encode(['join' => 'and', 'rules' => [rule('stock', 'gt', '2147483647')]]), false))->toContain('2147483647');
    $filter->normalize($request, json_encode(['join' => 'and', 'rules' => [rule('stock', 'gt', '2.5')]]), false);
})->throws(ValidationException::class);
