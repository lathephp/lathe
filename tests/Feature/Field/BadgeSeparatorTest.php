<?php

use Illuminate\Support\Facades\Gate;
use Inertia\Testing\AssertableInertia;
use Lathe\Field\Field;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

function labelsCell($test, int $id): array
{
    $rows = $test->getJson('/lathe/api/resources/customers?q=ann.taylor')->assertOk()->json('table.rows');

    return collect($rows)->firstWhere('id', $id)['cells']['details->labels'];
}

it('draws one badge per trimmed part on the list', function () {
    $cell = labelsCell($this, 1);

    expect($cell['badges'])->toBe([['display' => 'vip', 'type' => 'info'], ['display' => 'wholesale', 'type' => 'info']]);
    expect($cell['display'])->toBe('vip, wholesale');
});

it('carries the same badges on the detail page', function () {
    $this->get('/lathe/resources/customers/1')
        ->assertOk()
        ->assertInertia(fn ($page) => $page->where('record.fields', fn ($fields) => collect($fields)->firstWhere('key', 'details->labels')['badges'] === [
            ['display' => 'vip', 'type' => 'info'],
            ['display' => 'wholesale', 'type' => 'info'],
        ]));
});

it('sends no badge for a missing, empty or blank value', function (?array $details) {
    Customer::query()->whereKey(1)->firstOrFail()->forceFill(['details' => $details])->save();

    expect(labelsCell($this, 1)['badges'])->toBe([]);
})->with([[['tier' => 'gold']], [['labels' => '']], [['labels' => ' , ']], [null]]);

it('types each part through map()', function () {
    $field = Field::badge('Labels', 'details->labels')->separator(',')->map(['vip' => 'success']);
    $customer = (new Customer)->forceFill(['details' => ['labels' => 'vip, wholesale']]);

    expect($field->cell($customer)['badges'])->toBe([['display' => 'vip', 'type' => 'success'], ['display' => 'wholesale', 'type' => 'info']]);
});

it('leaves the split badge out of the record header and the phone card, which show the record\'s one badge', function () {
    $phoneCard = $this->getJson('/lathe/api/resources/customers')->assertOk()->json('table.phoneCard');

    $this->get('/lathe/resources/customers/1')
        ->assertInertia(fn (AssertableInertia $page) => $page->where('record.header.badge', null));

    expect($phoneCard['badge'])->toBeNull();
});
