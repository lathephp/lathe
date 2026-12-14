<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * Each customer's order total in cents, keyed by customer id, biggest first.
 *
 * @return array<int, int>
 */
function spentByCustomer(): array
{
    return DB::table('orders')->groupBy('customer_id')->selectRaw('customer_id, sum(total_cents) as spent')
        ->orderByDesc('spent')->orderByDesc('customer_id')->pluck('spent', 'customer_id')
        ->mapWithKeys(fn ($spent, $id) => [(int) $id => (int) $spent])->all();
}

it('sorts Customers by Spent, the biggest spender first and then the smallest', function () {
    $spent = spentByCustomer();
    $biggest = $this->getJson('/lathe/api/resources/customers?sort=-orders_sum_total_cents')->assertOk()->json('table.rows.0');
    $smallest = $this->getJson('/lathe/api/resources/customers?sort=orders_sum_total_cents')->assertOk()->json('table.rows.0');

    expect((int) $biggest['id'])->toBe(array_key_first($spent))
        ->and((int) $smallest['id'])->toBe(array_key_last($spent))
        ->and($biggest['cells']['orders_sum_total_cents']['display'])->toBe('$'.number_format(reset($spent) / 100, 2));
});

it('shows Spent as a sortable column and counts every customer with and without the sort', function () {
    $columns = $this->getJson('/lathe/api/resources/customers')->assertOk()->json('table.columns');

    // Right after Email, so it shows at 1280 without scrolling the table sideways.
    expect(collect($columns)->firstWhere('key', 'orders_sum_total_cents'))->toMatchArray(['label' => 'Spent', 'sortable' => true])
        ->and(array_slice(array_column($columns, 'key'), 0, 3))->toBe(['name', 'email', 'orders_sum_total_cents']);

    $this->getJson('/lathe/api/resources/customers/count')->assertOk()->assertJsonPath('value', 1000);
    $this->getJson('/lathe/api/resources/customers/count?sort=-orders_sum_total_cents')->assertOk()->assertJsonPath('value', 1000);
});

it('keeps a customer\'s Spent and Orders cells after an inline save of another cell', function () {
    $id = array_key_first(spentByCustomer());
    $row = collect($this->getJson('/lathe/api/resources/customers?perPage=100&sort=-orders_sum_total_cents')->assertOk()->json('table.rows'))
        ->firstWhere('id', $id);

    $fields = $this->patchJson("/lathe/api/resources/customers/{$id}/field/".rawurlencode('details->vat'), ['value' => 'GB111'])
        ->assertOk()->json('fields');

    expect($row['cells']['orders_sum_total_cents']['display'])->not->toBe('')
        ->and($fields['details->vat']['value'])->toBe('GB111')
        ->and($fields['orders_sum_total_cents'])->toBe($row['cells']['orders_sum_total_cents'])
        ->and($fields['orders'])->toBe($row['cells']['orders']);
});
