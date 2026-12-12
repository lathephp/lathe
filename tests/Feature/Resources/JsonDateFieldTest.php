<?php

use Illuminate\Support\Facades\Gate;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

function sinceUrl(int $id): string
{
    return "/lathe/api/resources/customers/{$id}/field/".rawurlencode('details->since');
}

function putSinceDetails(int $id, ?array $details): void
{
    Customer::query()->whereKey($id)->firstOrFail()->forceFill(['details' => $details])->save();
}

/** The column's keys in name order: MySQL keeps a JSON object's keys in an order of its own. */
function sinceDetails(int $id): ?array
{
    $details = Customer::query()->findOrFail($id)->details;

    if (is_array($details)) {
        ksort($details);
    }

    return $details;
}

/** @return list<int> */
function sinceSortedIds(string $sort): array
{
    $rows = test()->getJson('/lathe/api/resources/customers?q=ann&per_page=100&sort='.rawurlencode($sort))->assertOk()->json('table.rows');

    return array_values(array_filter(array_column($rows, 'id'), fn (int $id) => in_array($id, [1, 2], true)));
}

it('saves a day into one key inline, keeps the others and reads it back in the cell', function () {
    putSinceDetails(1, ['vat' => 'GB123456789']);

    $this->patchJson(sinceUrl(1), ['value' => '2026-03-08'])->assertOk();

    expect(sinceDetails(1))->toBe(['since' => '2026-03-08', 'vat' => 'GB123456789']);

    $row = collect($this->getJson('/lathe/api/resources/customers?q=ann.taylor')->assertOk()->json('table.rows'))->firstWhere('id', 1);

    expect($row['cells']['details->since']['value'])->toBe('2026-03-08');
});

it('saves the day through the edit form and clears it with null or an empty value', function (?string $empty) {
    putSinceDetails(1, ['vat' => 'GB123456789']);
    $customer = Customer::query()->findOrFail(1);
    $base = ['name' => $customer->name, 'email' => $customer->email, 'country' => $customer->country, 'type' => $customer->type];

    $this->putJson('/lathe/api/resources/customers/1', [...$base, 'details' => ['vat' => 'GB123456789'], 'details->since' => '2026-03-08'])->assertOk();

    expect(sinceDetails(1))->toBe(['since' => '2026-03-08', 'vat' => 'GB123456789']);

    $this->putJson('/lathe/api/resources/customers/1', [...$base, 'details' => sinceDetails(1), 'details->since' => $empty])->assertOk();

    expect(sinceDetails(1)['since'] ?? null)->toBeNull()
        ->and(sinceDetails(1)['vat'])->toBe('GB123456789');
})->with(['null' => [null], 'empty' => ['']]);

it('sorts the index by the day in the JSON key', function () {
    putSinceDetails(1, ['since' => '2026-04-01']);
    putSinceDetails(2, ['since' => '2026-03-08']);

    expect(sinceSortedIds('details->since'))->toBe([2, 1])
        ->and(sinceSortedIds('-details->since'))->toBe([1, 2]);
});

it('refuses a value that is not a day and leaves the column alone', function () {
    putSinceDetails(1, ['since' => '2026-03-08', 'vat' => 'GB123456789']);

    $this->patchJson(sinceUrl(1), ['value' => 'soon'])->assertUnprocessable();

    expect(sinceDetails(1))->toBe(['since' => '2026-03-08', 'vat' => 'GB123456789']);
});
