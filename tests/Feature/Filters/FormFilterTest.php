<?php

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Lathe\Field\Field;
use Lathe\Filters\FormFilter;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Factories\UserFactory;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    Gate::define('viewLathe', fn (User $user) => $user->email === 'admin@lathephp.com');
    $this->actingAs(UserFactory::new()->create(['email' => 'admin@lathephp.com']));

    $customers = [
        'usCompany' => ['US', 'company'],
        'usPerson' => ['US', 'person'],
        'gbCompany' => ['GB', 'company'],
    ];
    $this->orders = [];

    foreach ($customers as $name => [$country, $type]) {
        $customer = Customer::forceCreate(['name' => $name, 'email' => "{$name}@example.com", 'country' => $country, 'type' => $type]);
        $this->orders[$name] = Order::forceCreate(['customer_id' => $customer->id, 'number' => "ORD-{$country}-".strtoupper($type[0]), 'status' => 'pending', 'total_cents' => 1000, 'placed_at' => '2026-01-10 14:00:00'])->id;
    }
});

it('lists only the orders of US company customers for country US and type company', function () {
    $rows = $this->getJson('/lathe/api/resources/orders?filter[customer-profile][country]=US&filter[customer-profile][type]=company')
        ->assertOk()
        ->json('table.rows');

    expect(array_column($rows, 'id'))->toBe([$this->orders['usCompany']]);
});

it('sends the chip text the customer profile filter indicates', function (string $query, string $indication) {
    $this->getJson("/lathe/api/resources/orders?{$query}")
        ->assertOk()
        ->assertJsonPath('filters.indications', ['customer-profile' => $indication]);
})->with([
    'a US company' => ['filter[customer-profile][country]=US&filter[customer-profile][type]=company', 'Customer: US companies'],
    'a country alone' => ['filter[customer-profile][country]=GB', 'Customer: GB'],
]);

it('answers 422 for a customer profile value it does not take', function (string $query) {
    $this->getJson("/lathe/api/resources/orders?{$query}")
        ->assertUnprocessable()
        ->assertJsonPath('errors.filter.0', 'The customer-profile filter value is not valid.');
})->with([
    'an input it has not' => ['filter[customer-profile][city]=x'],
    'a country it does not offer' => ['filter[customer-profile][country]=ZZ'],
    'a value that is not a map' => ['filter[customer-profile]=US'],
]);

it('indicates the picked statuses and leaves the placed date to the client', function () {
    $this->getJson('/lathe/api/resources/orders?filter[status][]=pending&filter[status][]=paid&filter[placed][from]=2026-01-01')
        ->assertOk()
        ->assertJsonPath('filters.indications', ['status' => 'Status: Pending or Paid']);
});

it('lists the customer profile filter as a form filter with its two inputs', function () {
    $filters = collect($this->getJson('/lathe/api/resources/orders/filters')->assertOk()->json('filters'))->keyBy('key');
    $profile = $filters['customer-profile'];

    expect($profile['component'])->toBe('form-filter')
        ->and($profile['name'])->toBe('Customer profile')
        ->and(array_column($profile['fields'], 'attribute'))->toBe(['country', 'type'])
        ->and($profile['fields'][1]['options'])->toBe([['value' => 'person', 'label' => 'Person'], ['value' => 'company', 'label' => 'Company']]);
});

it('refuses an input that is not one value, even on a field with no rules', function () {
    $filter = new class extends FormFilter
    {
        public function fields(LatheRequest $request): array
        {
            return [Field::text('Note')];
        }

        public function apply(LatheRequest $request, Builder $query, mixed $value): Builder
        {
            return $query;
        }
    };

    expect($filter->normalize(app(LatheRequest::class), ['note' => 'late'], false))->toBe(['note' => 'late']);
    $filter->normalize(app(LatheRequest::class), ['note' => ['late', 'early']], false);
})->throws(ValidationException::class);
