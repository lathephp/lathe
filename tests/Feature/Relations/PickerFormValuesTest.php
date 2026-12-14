<?php

namespace Lathe\Tests\Feature\Relations;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Lathe\Field\Field;
use Lathe\Field\FormData;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class FormValuesCustomer extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Customer::class)->title('name')->searchable(['name'])->pickerResults(100)->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::text('Name')];
    }
}

/** A row that points at a customer. */
class FormValuesOwner extends Model
{
    protected $table = 'form_values_owners';

    public $timestamps = false;

    protected $guarded = [];

    /**
     * @return BelongsTo<Customer, $this>
     */
    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }
}

/** The Customer picker follows the form's customer_type. */
class FormValuesOwnerResource extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(FormValuesOwner::class)->title('id')->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::belongsTo('Customer')->resource(FormValuesCustomer::class)->nullable()->dependsOn('customer_type')
                ->relatableQuery(fn (LatheRequest $request, Builder $query, FormData $form) => $form->has('customer_type') ? $query->where('type', $form->get('customer_type')) : $query),
        ];
    }
}

/** The same picker with a closure that takes no form. */
class FormValuesTwoArgumentResource extends FormValuesOwnerResource
{
    public static function uriKey(): string
    {
        return 'form-values-two-arguments';
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::belongsTo('Customer')->resource(FormValuesCustomer::class)->nullable()->relatableQuery(fn (LatheRequest $request, Builder $query) => $query->where('type', 'company'))];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Schema::create('form_values_owners', function (Blueprint $table) {
        $table->id();
        $table->foreignId('customer_id')->nullable();
    });
    Gate::define('viewLathe', fn () => true);
    Lathe::registerResources(FormValuesCustomer::class, FormValuesOwnerResource::class, FormValuesTwoArgumentResource::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * @return list<string>
 */
function pickedTypes(mixed $response): array
{
    $ids = array_column($response->assertOk()->json('items'), 'value');

    return Customer::query()->whereKey($ids)->pluck('type')->unique()->sort()->values()->all();
}

it('lists the customers the closure leaves for the form values the picker sends', function (string $type) {
    $response = $this->getJson('/lathe/api/resources/form-values-owner-resources/associatable/customer?q=&values[customer_type]='.$type);

    expect(pickedTypes($response))->toBe([$type]);
})->with(['company', 'person']);

it('lists every customer when the picker sends no values', function () {
    $response = $this->getJson('/lathe/api/resources/form-values-owner-resources/associatable/customer?q=');

    expect(pickedTypes($response))->toBe(['company', 'person']);
});

it('still runs a closure that takes two arguments', function () {
    $response = $this->getJson('/lathe/api/resources/form-values-two-arguments/associatable/customer?q=&values[customer_type]=person');

    expect(pickedTypes($response))->toBe(['company']);
});

it('refuses a saved customer the narrowed picker would not list, and saves one it would', function () {
    $person = Customer::query()->where('type', 'person')->value('id');
    $company = Customer::query()->where('type', 'company')->value('id');

    $response = $this->postJson('/lathe/api/resources/form-values-owner-resources', ['customer_type' => 'company', 'customer' => ['value' => $person]])
        ->assertUnprocessable();

    expect($response->json('errors.customer.0'))->toEndWith('must be a valid relation.')
        ->and(FormValuesOwner::query()->count())->toBe(0);

    $this->postJson('/lathe/api/resources/form-values-owner-resources', ['customer_type' => 'company', 'customer' => ['value' => $company]])->assertCreated();

    expect(FormValuesOwner::query()->firstOrFail()->customer_id)->toBe($company);
});

it('saves any customer when the form has no customer type', function () {
    $person = Customer::query()->where('type', 'person')->value('id');

    $this->postJson('/lathe/api/resources/form-values-owner-resources', ['customer' => ['value' => $person]])->assertCreated();

    expect(FormValuesOwner::query()->firstOrFail()->customer_id)->toBe($person);
});

it('lists the same categories with and without form values', function () {
    $plain = $this->getJson('/lathe/api/resources/products/associatable/category?q=')->assertOk()->json('items');
    $with = $this->getJson('/lathe/api/resources/products/associatable/category?q=&values[customer_type]=company')->assertOk()->json('items');

    expect($plain)->not->toBeEmpty()
        ->and($with)->toBe($plain);
});

it('narrows the real order form by customer type, and saves without storing it', function () {
    $fields = collect($this->getJson('/lathe/api/resources/orders/creation-fields')->assertOk()->json('fields'));
    $keys = $fields->pluck('key')->all();
    $type = $fields->firstWhere('key', 'customer_type');

    expect($type['component'])->toBe('select-field')
        ->and($type['computed'])->toBeFalse()
        ->and(array_search('customer_type', $keys))->toBe(array_search('customer', $keys) + 1)
        ->and($fields->firstWhere('key', 'customer')['dependsOn'])->toContain('customer_type');

    $company = Customer::query()->where('type', 'company')->value('id');
    $person = Customer::query()->where('type', 'person')->value('id');
    $payload = ['number' => 'TYPE-0001', 'status' => 'pending', 'placed_at' => '2026-05-01 10:00:00', 'total_cents' => 125, 'customer_type' => 'company'];

    $this->postJson('/lathe/api/resources/orders', $payload + ['customer' => ['value' => $person]])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('customer');

    $this->postJson('/lathe/api/resources/orders', $payload + ['customer' => ['value' => $company]])->assertCreated();

    $order = Order::query()->where('number', 'TYPE-0001')->firstOrFail();

    expect($order->customer_id)->toBe($company)
        ->and($order->total_cents)->toBe(12500)
        ->and($order->getAttributes())->not->toHaveKey('customer_type');

    $edit = collect($this->getJson('/lathe/api/resources/orders/'.$order->getKey().'/update-fields')->assertOk()->json('fields'));

    expect($edit->firstWhere('key', 'customer_type')['value'])->toBe('company');
});
