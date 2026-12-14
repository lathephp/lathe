<?php

use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Inertia\Testing\AssertableInertia;
use Lathe\Dashboards\DashboardFilters;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Preferences\UserPreference;
use Lathe\Testing\LatheTest;
use Lathe\Tests\Fixtures\Dashboards\Cards;
use Lathe\Tests\Fixtures\Dashboards\Filtered;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => in_array($user->email, ['admin@lathephp.com', 'editor@lathephp.com'], true));
    config(['inertia.testing.ensure_pages_exist' => false]);
    Lathe::registerDashboards(Cards::class);
});

function filtersAs(string $email): User
{
    // A test may have registered its own Filtered first; the registry keeps the first.
    Lathe::registerDashboards(Filtered::class);
    $user = User::where('email', $email)->firstOrFail();
    test()->actingAs($user);

    return $user;
}

const FILTERS_URL = '/lathe/api/dashboards/filtered/filters';
const FILTERS_PAGE = '/lathe/dashboards/filtered';

it('reads the filters from the URL and sends their fields with the values', function () {
    filtersAs('admin@lathephp.com');

    $this->get(FILTERS_PAGE.'?dashboard[country]=US&dashboard[status][]=paid')->assertInertia(fn (AssertableInertia $page) => $page
        ->where('dashboard.filterValues', ['country' => 'US', 'status' => ['paid']])
        ->where('dashboard.filters.0.attribute', 'country')
        ->where('dashboard.filters.0.value', 'US')
        ->where('dashboard.filters.1.attribute', 'status')
        ->where('dashboard.filters.1.value', ['paid']));

    // A session with no saved row shows the same from the URL alone.
    filtersAs('admin@lathephp.com');
    $this->get(FILTERS_PAGE.'?dashboard[country]=US&dashboard[status][]=paid')->assertInertia(fn (AssertableInertia $page) => $page
        ->where('dashboard.filterValues', ['country' => 'US', 'status' => ['paid']]));
});

it('restores the saved filters on a visit with no query, and clears them', function () {
    filtersAs('admin@lathephp.com');

    $this->putJson(FILTERS_URL, ['filters' => ['country' => 'US', 'status' => ['paid', 'shipped']]])->assertOk();

    $this->get(FILTERS_PAGE)->assertInertia(fn (AssertableInertia $page) => $page
        ->where('dashboard.filterValues', ['country' => 'US', 'status' => ['paid', 'shipped']])
        ->where('dashboard.filters.0.value', 'US'));

    $this->deleteJson(FILTERS_URL)->assertNoContent();
    $this->get(FILTERS_PAGE)->assertInertia(fn (AssertableInertia $page) => $page
        ->where('dashboard.filterValues', [])
        ->where('dashboard.filters.0.value', null));

    $this->putJson(FILTERS_URL, ['filters' => ['country' => 'US']])->assertOk();
    $this->putJson(FILTERS_URL, ['filters' => ['country' => '', 'status' => []]])->assertOk();
    expect(UserPreference::count())->toBe(0);
    $this->get(FILTERS_PAGE)->assertInertia(fn (AssertableInertia $page) => $page->where('dashboard.filterValues', []));
});

it('lets a URL win over the saved filters', function () {
    filtersAs('admin@lathephp.com');
    $this->putJson(FILTERS_URL, ['filters' => ['country' => 'US']])->assertOk();

    $this->get(FILTERS_PAGE.'?dashboard[country]=DE')->assertInertia(fn (AssertableInertia $page) => $page
        ->where('dashboard.filterValues', ['country' => 'DE']));
});

it('never shows one user the saved filters of another', function () {
    filtersAs('admin@lathephp.com');
    $this->putJson(FILTERS_URL, ['filters' => ['country' => 'US']])->assertOk();

    filtersAs('editor@lathephp.com');
    $this->get(FILTERS_PAGE)->assertInertia(fn (AssertableInertia $page) => $page->where('dashboard.filterValues', []));
});

it('answers 422 for a forged value and saves nothing', function () {
    filtersAs('admin@lathephp.com');

    $this->get(FILTERS_PAGE.'?dashboard[country]=XX')->assertStatus(422);
    $this->get(FILTERS_PAGE.'?dashboard[status]=paid')->assertStatus(422);
    $this->get(FILTERS_PAGE.'?dashboard[status][]=bogus')->assertStatus(422);
    $this->get(FILTERS_PAGE.'?dashboard[evil]=1')->assertStatus(422);
    $this->get(FILTERS_PAGE.'?dashboard[country][]=US')->assertStatus(422);

    $this->putJson(FILTERS_URL, ['filters' => ['country' => 'XX']])->assertStatus(422)->assertJsonValidationErrors('country');
    $this->putJson(FILTERS_URL, ['filters' => ['status' => 'paid']])->assertStatus(422)->assertJsonValidationErrors('status');
    $this->putJson(FILTERS_URL, ['filters' => ['evil' => '1']])->assertStatus(422)->assertJsonValidationErrors('evil');
    $this->putJson(FILTERS_URL, ['filters' => ['country' => ['US']]])->assertStatus(422)->assertJsonValidationErrors('country');

    expect(UserPreference::count())->toBe(0);
});

it('answers 422 for a dotted unknown key and for a status map', function () {
    filtersAs('admin@lathephp.com');

    $this->get(FILTERS_PAGE.'?dashboard[evil.x]=1')->assertStatus(422);
    $this->get(FILTERS_PAGE.'?dashboard[status][x]=paid')->assertStatus(422);
    $this->putJson(FILTERS_URL, ['filters' => ['evil.x' => '1']])->assertStatus(422);
    $this->putJson(FILTERS_URL, ['filters' => ['status' => ['x' => 'paid']]])->assertStatus(422);

    expect(UserPreference::count())->toBe(0);
});

it('answers 422 for a status that names an option twice, and keeps the saved filters', function () {
    filtersAs('admin@lathephp.com');
    $this->putJson(FILTERS_URL, ['filters' => ['status' => ['shipped']]])->assertOk();

    $this->get(FILTERS_PAGE.'?dashboard[status][]=paid&dashboard[status][]=paid')->assertStatus(422);
    $this->putJson(FILTERS_URL, ['filters' => ['status' => ['paid', 'paid']]])->assertStatus(422)->assertJsonValidationErrors('status');
    $this->putJson(FILTERS_URL, ['filters' => ['status' => array_fill(0, 40000, 'paid')]])->assertStatus(422)->assertJsonValidationErrors('status');

    expect(UserPreference::sole()->value)->toBe(['status' => ['shipped']]);
});

it('refuses blank statuses in a panel whose app trims no strings', function () {
    // The options rule skips a blank string, so only this keeps distinct blanks from growing the list.
    $filters = new DashboardFilters(new Filtered, LatheRequest::create('/'));

    expect(fn () => $filters->validated(['status' => ['paid', ' ', '  ', '   ', '    ']]))->toThrow(ValidationException::class);
});

it('ignores a saved value the dashboard no longer accepts', function () {
    $user = filtersAs('admin@lathephp.com');
    UserPreference::create(['user_id' => (string) $user->getKey(), 'key' => 'dashboard-filters:filtered', 'value' => ['country' => 'XX']]);

    $this->get(FILTERS_PAGE)->assertInertia(fn (AssertableInertia $page) => $page->where('dashboard.filterValues', []));
});

it('keeps the saved values the dashboard still accepts beside one it no longer does', function () {
    $user = filtersAs('admin@lathephp.com');
    UserPreference::create(['user_id' => (string) $user->getKey(), 'key' => 'dashboard-filters:filtered', 'value' => ['country' => 'US', 'status' => ['refunded']]]);

    $this->get(FILTERS_PAGE)->assertInertia(fn (AssertableInertia $page) => $page->where('dashboard.filterValues', ['country' => 'US']));
});

it('sends no filter props for a dashboard with no filters, and refuses to save any', function () {
    filtersAs('admin@lathephp.com');

    $this->get('/lathe/dashboards/cards')->assertInertia(fn (AssertableInertia $page) => $page
        ->missing('dashboard.filters')
        ->missing('dashboard.filterValues'));

    $this->putJson('/lathe/api/dashboards/cards/filters', ['filters' => ['country' => 'US']])->assertStatus(422)->assertJsonValidationErrors('country');
});

it('answers 403 and 404 on the filter routes', function () {
    Lathe::registerDashboards(Filtered::make()->canSee(fn () => false));
    filtersAs('admin@lathephp.com');

    $this->putJson(FILTERS_URL, ['filters' => []])->assertForbidden();
    $this->deleteJson(FILTERS_URL)->assertForbidden();
    $this->putJson('/lathe/api/dashboards/nope/filters', ['filters' => []])->assertNotFound();
    $this->deleteJson('/lathe/api/dashboards/nope/filters')->assertNotFound();
});

it('saves and clears the filters through the testing kit', function () {
    filtersAs('admin@lathephp.com');

    LatheTest::dashboard('filtered')->saveFilters(['country' => 'US'])->assertOk()->assertJsonPath('filters.country', 'US');
    expect(UserPreference::count())->toBe(1);

    LatheTest::dashboard('filtered')->resetFilters()->assertNoContent();
    expect(UserPreference::count())->toBe(0);
});
