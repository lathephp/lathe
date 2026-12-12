<?php

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/** The Total cell of the one order whose number the search names. */
function totalCellOf(string $number): array
{
    $rows = test()->getJson('/lathe/api/resources/orders?q='.$number)->assertOk()->json('table.rows');

    return collect($rows)->firstWhere('title', $number)['cells']['total_cents'];
}

it('tones and bolds an order Total of $1,000.00 or more, and leaves a small one plain', function () {
    Order::forceCreate(['customer_id' => 1, 'number' => 'TONE-BIG', 'status' => 'paid', 'total_cents' => 125000, 'placed_at' => now()]);
    Order::forceCreate(['customer_id' => 1, 'number' => 'TONE-SMALL', 'status' => 'paid', 'total_cents' => 4000, 'placed_at' => now()]);

    $big = totalCellOf('TONE-BIG');
    $small = totalCellOf('TONE-SMALL');

    expect($big['tone'] ?? null)->toBe('success')
        ->and($big['bold'] ?? null)->toBeTrue()
        ->and($small)->not->toHaveKey('tone')
        ->and($small)->not->toHaveKey('bold');
});

it('takes a fixed tone and weight as well as a closure', function () {
    $order = Order::query()->firstOrFail();

    $cell = Field::text('Number')->cellTone('danger')->bold()->indexCell($order);

    expect($cell['tone'])->toBe('danger')->and($cell['bold'])->toBeTrue();
});

it('refuses a tone no style draws while debugging', function () {
    config(['app.debug' => true]);

    Field::text('Number')->cellTone('purple')->indexCell(Order::query()->firstOrFail());
})->throws(LogicException::class, 'a cell tone is one of success, info, warning, danger, neutral');

it('drops a tone no style draws in production', function () {
    config(['app.debug' => false]);

    expect(Field::text('Number')->cellTone('purple')->indexCell(Order::query()->firstOrFail()))->not->toHaveKey('tone');
});

it('keeps the bold initials of a UI-Avatar field', function () {
    $field = Field::uiAvatar('Avatar', 'name')->bold();

    expect($field->resolve(User::query()->firstOrFail())['style']['bold'])->toBeTrue();
});
