<?php

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Gate;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Tests\Fixtures\Dashboards\FilteredCards;
use Lathe\Tests\Fixtures\Widgets\FilterProbe;
use Lathe\Tests\Fixtures\Widgets\PlainProbe;
use Lathe\Tests\Fixtures\Widgets\UndeclaredProbe;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Cache::flush();
    Gate::define('viewLathe', fn (User $user) => in_array($user->email, ['admin@lathephp.com', 'editor@lathephp.com'], true));
    config(['inertia.testing.ensure_pages_exist' => false]);
    FilterProbe::$calls = 0;
    PlainProbe::$calls = 0;
    FilteredCards::$widgets = [new FilterProbe, new PlainProbe, new UndeclaredProbe];
    Lathe::registerDashboards(FilteredCards::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

const CARDS_URL = '/lathe/api/dashboards/filtered-cards/widgets/';

it('hands a card the dashboard values it declared', function () {
    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=US&dashboard[status][]=paid')
        ->assertOk()
        ->assertJsonPath('value', ['country' => 'US', 'status' => ['paid'], 'range' => null]);
});

it('hands a card null and its default for a filter that is not set', function () {
    $this->getJson(CARDS_URL.'filter-probe')
        ->assertOk()
        ->assertJsonPath('value', ['country' => null, 'status' => 'none', 'range' => null]);
});

it('keeps the filters when the card is shown for the dashboard range', function () {
    $this->getJson(CARDS_URL.'filter-probe?range=7&dashboard[country]=GB')
        ->assertOk()
        ->assertJsonPath('value.country', 'GB')
        ->assertJsonPath('value.range', '7');
});

it('answers 422 for a forged filter and never calculates the card', function () {
    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=XX')->assertStatus(422);
    $this->getJson(CARDS_URL.'filter-probe?dashboard[nothing]=1')->assertStatus(422);
    $this->getJson(CARDS_URL.'plain-probe?dashboard[country]=XX')->assertStatus(422);
    $this->get('/lathe/api/dashboards/filtered-cards/widgets/filter-probe/csv?dashboard[country]=XX', ['Accept' => 'application/json'])->assertStatus(422);

    expect(FilterProbe::$calls)->toBe(0)->and(PlainProbe::$calls)->toBe(0);
});

it('answers 422 for a status that names an option twice and never calculates the card', function () {
    $this->getJson(CARDS_URL.'filter-probe?dashboard[status][]=paid&dashboard[status][]=paid')->assertStatus(422);

    expect(FilterProbe::$calls)->toBe(0);
});

it('reuses one cache entry for the same filters and splits it for different ones', function () {
    $us = CARDS_URL.'filter-probe?dashboard[country]=US';

    $this->getJson($us)->assertJsonPath('value.country', 'US');
    $this->getJson($us)->assertJsonPath('value.country', 'US');
    expect(FilterProbe::$calls)->toBe(1);

    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=GB')->assertJsonPath('value.country', 'GB');
    $this->getJson(CARDS_URL.'filter-probe')->assertJsonPath('value.country', null);
    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=US&dashboard[status][]=paid')->assertJsonPath('value.status', ['paid']);
    expect(FilterProbe::$calls)->toBe(4);
});

it('never shares a cached card between two users with different filters', function () {
    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=US')->assertJsonPath('value.country', 'US');

    $this->actingAs(User::where('email', 'editor@lathephp.com')->firstOrFail());
    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=GB')->assertJsonPath('value.country', 'GB');

    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
    $this->getJson(CARDS_URL.'filter-probe?dashboard[country]=US')->assertJsonPath('value.country', 'US');

    expect(FilterProbe::$calls)->toBe(2);
});

it('keeps the cache entry of a card that declares no filter, whatever the dashboard says', function () {
    $this->getJson(CARDS_URL.'plain-probe')->assertJsonPath('value', 1);
    $this->getJson(CARDS_URL.'plain-probe?dashboard[country]=US')->assertJsonPath('value', 1);
    $this->getJson(CARDS_URL.'plain-probe?dashboard[status][]=paid&dashboard[country]=GB')->assertJsonPath('value', 1);

    expect(PlainProbe::$calls)->toBe(1);
});

it('throws for a filter the card never declared', function () {
    expect(fn () => (new UndeclaredProbe)->resolve(LatheRequest::create('/')))->toThrow(LogicException::class, UndeclaredProbe::class);

    $this->withoutExceptionHandling();

    expect(fn () => $this->getJson(CARDS_URL.'undeclared-probe'))->toThrow(LogicException::class, UndeclaredProbe::class);
});

it('describes the filters a card reads, and nothing for a card that reads none', function () {
    expect((new FilterProbe)->descriptor()['dashboardFilters'])->toBe(['country', 'status'])
        ->and((new PlainProbe)->descriptor())->not->toHaveKey('dashboardFilters');

    $this->getJson('/lathe/api/dashboards/filtered-cards/widgets')->assertOk()
        ->assertJsonPath('widgets.0.dashboardFilters', ['country', 'status'])
        ->assertJsonMissingPath('widgets.1.dashboardFilters');
});
