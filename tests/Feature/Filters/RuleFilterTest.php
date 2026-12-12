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
