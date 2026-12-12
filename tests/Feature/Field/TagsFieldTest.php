<?php

use Illuminate\Support\Facades\Gate;
use Workbench\App\Models\Customer;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('names the typed tags in the Tag order toast', function () {
    $order = Order::findOrFail(1);

    $this->postJson('/lathe/api/resources/orders/action', [
        'action' => 'tag-order',
        'selection' => ['mode' => 'ids', 'ids' => [1]],
        'fields' => ['tags' => ['late', 'call customer']],
    ])
        ->assertOk()
        ->assertJsonPath('result.message', "{$order->number} tagged: late, call customer");
});

it('saves the Customer labels as one comma-joined string and reads them back as tags', function (array $labels, string $stored, array $read) {
    $customer = Customer::findOrFail(1);
    $customer->forceFill(['details' => ['vat' => 'GB1']])->save();

    $this->putJson('/lathe/api/resources/customers/1', [
        'name' => $customer->name, 'email' => $customer->email, 'country' => $customer->country, 'type' => $customer->type,
        'details' => ['vat' => 'GB1'],
        'details->labels' => $labels,
    ])->assertOk();

    expect($customer->fresh()->details['labels'])->toBe($stored);

    $fields = collect($this->getJson('/lathe/api/resources/customers/1/update-fields')->assertOk()->json('fields'))
        ->where('component', 'tags-field')->keyBy('attribute');

    expect($fields['details->labels']['value'])->toBe($read);
})->with([
    'two labels' => [['red', 'blue'], 'red,blue', ['red', 'blue']],
    'a repeat and a blank' => [['a', 'a', ' ', 'b'], 'a,b', ['a', 'b']],
]);
