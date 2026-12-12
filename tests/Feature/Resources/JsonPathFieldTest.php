<?php

use Illuminate\Support\Facades\Gate;
use Lathe\ActionEvents\ActionEvent;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

function vatUrl(int $id): string
{
    return "/lathe/api/resources/customers/{$id}/field/".rawurlencode('details->vat');
}

function setDetails(int $id, ?array $details): void
{
    Customer::query()->whereKey($id)->firstOrFail()->forceFill(['details' => $details])->save();
    ActionEvent::query()->delete();
}

/** The column's keys in name order: MySQL keeps a JSON object's keys in an order of its own. */
function storedDetails(int $id): ?array
{
    $details = Customer::query()->findOrFail($id)->details;

    if (is_array($details)) {
        ksort($details);
    }

    return $details;
}

it('reads one key of a JSON column in the index cell', function () {
    setDetails(1, ['tier' => 'gold', 'vat' => 'GB1']);

    $row = collect($this->getJson('/lathe/api/resources/customers?q=ann.taylor')->assertOk()->json('table.rows'))->firstWhere('id', 1);

    expect($row['cells']['details->vat']['value'])->toBe('GB1');
});

it('saves one key inline and keeps the others', function () {
    setDetails(1, ['tier' => 'gold', 'vat' => 'GB1']);

    $this->patchJson(vatUrl(1), ['value' => 'GB123456'])->assertOk();

    expect(storedDetails(1))->toBe(['tier' => 'gold', 'vat' => 'GB123456']);
});

it('saves the key into a null column', function () {
    setDetails(1, null);

    $this->patchJson(vatUrl(1), ['value' => 'GB123456'])->assertOk();

    expect(storedDetails(1))->toBe(['vat' => 'GB123456']);
});

it('refuses a value past the rule and leaves the column alone', function () {
    setDetails(1, ['tier' => 'gold', 'vat' => 'GB1']);

    $this->patchJson(vatUrl(1), ['value' => str_repeat('x', 21)])->assertUnprocessable();

    expect(storedDetails(1))->toBe(['tier' => 'gold', 'vat' => 'GB1']);
});

it('shows the key on the edit form and saves it through the form', function () {
    setDetails(1, ['tier' => 'gold', 'vat' => 'GB123456']);
    $customer = Customer::query()->findOrFail(1);

    $fields = collect($this->getJson('/lathe/api/resources/customers/1/update-fields')->assertOk()->json('fields'))->keyBy('attribute');

    expect($fields['details->vat']['value'])->toBe('GB123456');

    $this->putJson('/lathe/api/resources/customers/1', [
        'name' => $customer->name, 'email' => $customer->email, 'country' => $customer->country, 'type' => $customer->type,
        'details' => $fields['details']['value'],
        'details->vat' => 'GB999',
    ])->assertOk();

    expect(storedDetails(1))->toBe(['tier' => 'gold', 'vat' => 'GB999']);
});

it('records the details change on the inline save event', function () {
    setDetails(1, ['tier' => 'gold', 'vat' => 'GB1']);

    $this->patchJson(vatUrl(1), ['value' => 'GB123456'])->assertOk();

    $row = ActionEvent::sole();

    expect($row->changes['details'])->toContain('GB123456')
        // The row keeps the column as the database read it, in its own key order.
        ->and($row->original['details'])->toEqual(['tier' => 'gold', 'vat' => 'GB1']);
});

it('keeps a key the form changed in the whole column when the key field is left as it was', function () {
    setDetails(1, ['tier' => 'gold', 'vat' => 'GB1']);
    $customer = Customer::query()->findOrFail(1);
    $base = ['name' => $customer->name, 'email' => $customer->email, 'country' => $customer->country, 'type' => $customer->type];

    $this->putJson('/lathe/api/resources/customers/1', [...$base, 'details' => ['tier' => 'gold', 'vat' => 'CHANGED'], 'details->vat' => 'GB1'])->assertOk();

    expect(storedDetails(1))->toBe(['tier' => 'gold', 'vat' => 'CHANGED']);
});

it('adds no empty key to a null column when the form leaves the key field blank', function () {
    setDetails(1, null);
    $customer = Customer::query()->findOrFail(1);

    $this->putJson('/lathe/api/resources/customers/1', [
        'name' => $customer->name, 'email' => $customer->email, 'country' => $customer->country, 'type' => $customer->type,
        'details' => null, 'details->vat' => null,
    ])->assertOk();

    expect(storedDetails(1) ?? [])->not->toHaveKey('vat');
});
