<?php

namespace Lathe\Tests\Feature\Workbench;

use Illuminate\Support\Facades\Gate;
use Inertia\Testing\AssertableInertia;
use Lathe\ActionEvents\ActionEvent;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    Order::whereKey(1)->update(['status' => 'pending']);
    Order::whereKey(2)->update(['status' => 'shipped']);
});

/**
 * The uriKeys an order's row offers on the Orders list, found by its number.
 *
 * @return list<string>
 */
function rowActionsOf(int $id): array
{
    $number = Order::findOrFail($id)->number;
    $rows = collect(test()->getJson('/lathe/api/resources/orders?q='.$number)->assertOk()->json('table.rows'));

    return $rows->firstWhere('id', $id)['actions'];
}

it('leaves Reship out of a pending order\'s menus and lists it on a shipped one', function () {
    $pending = collect($this->getJson('/lathe/api/resources/orders/actions?display=detail&resourceId=1')->assertOk()->json('actions'));
    $shipped = collect($this->getJson('/lathe/api/resources/orders/actions?display=detail&resourceId=2')->assertOk()->json('actions'));

    expect($pending->pluck('uriKey'))->not->toContain('reship')
        ->and($shipped->firstWhere('uriKey', 'reship'))->toMatchArray(['authorizedToRun' => true, 'hideWhenRefused' => true])
        ->and(rowActionsOf(1))->not->toContain('reship')
        ->and(rowActionsOf(2))->toContain('reship');
});

it('counts only the actions a record lists in its menu', function () {
    $pending = $this->getJson('/lathe/api/resources/orders/actions?display=detail&resourceId=1')->assertOk()->json();
    $shipped = $this->getJson('/lathe/api/resources/orders/actions?display=detail&resourceId=2')->assertOk()->json();

    expect(array_sum($shipped['counts']) - array_sum($pending['counts']))->toBe(1)
        ->and(array_sum($pending['counts']))->toBe(count($pending['actions']));
});

it('leaves Reship out of a pending order\'s page and lists it on a shipped one', function () {
    $this->get('/lathe/resources/orders/1')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
        ->where('actions.actions', fn ($actions) => ! collect($actions)->pluck('uriKey')->contains('reship')));
    $this->get('/lathe/resources/orders/2')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
        ->where('actions.actions', fn ($actions) => collect($actions)->pluck('uriKey')->contains('reship')));
});

it('keeps Reship in the list menu and reships only the shipped order of two', function () {
    $index = collect($this->getJson('/lathe/api/resources/orders/actions?display=index')->assertOk()->json('actions'));
    $before = (int) ActionEvent::max('id');

    $this->postJson('/lathe/api/resources/orders/action', ['action' => 'reship', 'selection' => ['mode' => 'ids', 'ids' => [1, 2]], 'fields' => []])
        ->assertOk()
        ->assertJsonPath('permitted', 1)
        ->assertJsonPath('skipped', 1)
        ->assertJsonPath('result.message', Order::findOrFail(2)->number.' reshipped.');

    expect($index->firstWhere('uriKey', 'reship'))->toMatchArray(['showOnTableRow' => true, 'hideWhenRefused' => true])
        ->and(ActionEvent::where('id', '>', $before)->pluck('actionable_id')->all())->toBe(['2']);
});

it('answers 403 to Reship on a pending order by its endpoint', function () {
    $before = (int) ActionEvent::max('id');

    $this->postJson('/lathe/api/resources/orders/action', ['action' => 'reship', 'selection' => ['mode' => 'ids', 'ids' => [1]], 'fields' => []])
        ->assertForbidden();

    expect(ActionEvent::where('id', '>', $before)->count())->toBe(0);
});
