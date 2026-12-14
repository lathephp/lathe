<?php

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Gate;
use Inertia\Testing\AssertableInertia;
use Lathe\Lathe;
use Lathe\Preferences\UserPreference;
use Lathe\Testing\LatheTest;
use Lathe\Tests\Fixtures\Dashboards\FilteredCards;
use Lathe\Tests\Fixtures\Dashboards\HiddenCards;
use Lathe\Tests\Fixtures\Widgets\ChoiceTrend;
use Lathe\Tests\Fixtures\Widgets\ChoiceTrendTwin;
use Lathe\Tests\Fixtures\Widgets\PlainProbe;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Cache::flush();
    Gate::define('viewLathe', fn (User $user) => in_array($user->email, ['admin@lathephp.com', 'editor@lathephp.com'], true));
    config(['inertia.testing.ensure_pages_exist' => false]);
    ChoiceTrend::$calls = 0;
    FilteredCards::$widgets = [new ChoiceTrend, new ChoiceTrendTwin, new PlainProbe];
    Lathe::registerDashboards(FilteredCards::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

const CHOICE_CARDS = '/lathe/api/dashboards/filtered-cards/widgets/';

function pointOf(string $card, string $query = ''): int
{
    return test()->getJson(CHOICE_CARDS.$card.$query)->assertOk()->json('value.value');
}

it('reads the default with no param and the named choice with one, one cache entry per choice', function () {
    expect(pointOf('choice-trend'))->toBe(10)
        ->and(pointOf('choice-trend'))->toBe(10)
        ->and(ChoiceTrend::$calls)->toBe(1);

    expect(pointOf('choice-trend', '?choice=shipped'))->toBe(3)
        ->and(pointOf('choice-trend', '?choice=shipped'))->toBe(3)
        ->and(pointOf('choice-trend', '?choice=all'))->toBe(10)
        ->and(ChoiceTrend::$calls)->toBe(2);
});

it('keeps a saved choice for the user and serves it to a request with no param', function () {
    $url = CHOICE_CARDS.'choice-trend/choice';

    $this->getJson(CHOICE_CARDS.'choice-trend')->assertJsonPath('value.value', 10);
    $this->putJson($url, ['choice' => 'paid'])->assertOk()->assertJsonPath('choice', 'paid');

    // The cached default of before the pick is not served for it.
    $this->getJson(CHOICE_CARDS.'choice-trend')->assertJsonPath('value.value', 6);
    $this->get('/lathe/dashboards/filtered-cards')->assertInertia(fn (AssertableInertia $page) => $page
        ->where('widgets.0.choice', 'paid')
        ->where('widgets.0.choices', [['value' => 'all', 'label' => 'All'], ['value' => 'paid', 'label' => 'Paid'], ['value' => 'shipped', 'label' => 'Shipped']]));

    $this->actingAs(User::where('email', 'editor@lathephp.com')->firstOrFail());
    $this->getJson(CHOICE_CARDS.'choice-trend')->assertJsonPath('value.value', 10);
    $this->get('/lathe/dashboards/filtered-cards')->assertInertia(fn (AssertableInertia $page) => $page->where('widgets.0.choice', 'all'));
});

it('lets a query choice win over the saved one, and answers 422 for a choice outside the list', function () {
    $this->putJson(CHOICE_CARDS.'choice-trend/choice', ['choice' => 'paid'])->assertOk();
    expect(pointOf('choice-trend', '?choice=shipped'))->toBe(3);

    ChoiceTrend::$calls = 0;
    $this->getJson(CHOICE_CARDS.'choice-trend?choice=bogus')->assertStatus(422);
    $this->putJson(CHOICE_CARDS.'choice-trend/choice', ['choice' => 'bogus'])->assertStatus(422);
    $this->putJson(CHOICE_CARDS.'choice-trend/choice', [])->assertStatus(422);

    expect(ChoiceTrend::$calls)->toBe(0)
        ->and(UserPreference::where('key', 'widget-choice:dashboard:filtered-cards:choice-trend')->first()->value)->toBe(['choice' => 'paid']);
});

it('saves nothing for a forged first choice', function () {
    $this->putJson(CHOICE_CARDS.'choice-trend/choice', ['choice' => 'bogus'])->assertStatus(422);

    expect(UserPreference::where('key', 'like', 'widget-choice:%')->count())->toBe(0);
});

it('sends no choices for a card without them, and answers its choice route with 404', function () {
    $this->get('/lathe/dashboards/filtered-cards')->assertInertia(fn (AssertableInertia $page) => $page
        ->where('widgets.2.uriKey', 'plain-probe')
        ->missing('widgets.2.choices')
        ->missing('widgets.2.choice'));

    $this->putJson(CHOICE_CARDS.'plain-probe/choice', ['choice' => 'paid'])->assertNotFound();
    $this->putJson(CHOICE_CARDS.'nothing/choice', ['choice' => 'paid'])->assertNotFound();
    $this->putJson('/lathe/api/dashboards/nothing/widgets/choice-trend/choice', ['choice' => 'paid'])->assertNotFound();
});

it('answers 403 to a user who may not see the dashboard', function () {
    $this->actingAs(User::where('email', '!=', 'admin@lathephp.com')->where('email', '!=', 'editor@lathephp.com')->firstOrFail());

    $this->putJson(CHOICE_CARDS.'choice-trend/choice', ['choice' => 'paid'])->assertForbidden();
});

it('answers 403 for a dashboard or a card the user may not see, and saves nothing', function () {
    Lathe::registerDashboards(HiddenCards::class);

    $this->putJson('/lathe/api/dashboards/hidden-cards/widgets/choice-trend/choice', ['choice' => 'paid'])->assertForbidden();

    FilteredCards::$widgets = [ChoiceTrend::make()->canSee(fn () => false)];
    $this->putJson(CHOICE_CARDS.'choice-trend/choice', ['choice' => 'paid'])->assertForbidden();

    expect(UserPreference::where('key', 'like', 'widget-choice:%')->count())->toBe(0);
});

it('throws for an empty list and for a default outside it', function () {
    expect(fn () => (new ChoiceTrend)->choices([]))->toThrow(InvalidArgumentException::class)
        ->and(fn () => (new ChoiceTrend)->choices(['a' => 'A'], 'b'))->toThrow(InvalidArgumentException::class);

    $card = (new ChoiceTrend)->choices(['x' => 'X', 'y' => 'Y']);

    expect($card->descriptor()['choice'])->toBe('x');
});

it('leaves a second card on the same dashboard alone', function () {
    $this->putJson(CHOICE_CARDS.'choice-trend/choice', ['choice' => 'shipped'])->assertOk();

    expect(pointOf('choice-trend'))->toBe(3)
        ->and(pointOf('choice-trend-twin'))->toBe(10);

    $this->get('/lathe/dashboards/filtered-cards')->assertInertia(fn (AssertableInertia $page) => $page
        ->where('widgets.0.choice', 'shipped')
        ->where('widgets.1.choice', 'all'));
});

it('hands the choice to the card CSV', function () {
    expect($this->get(CHOICE_CARDS.'choice-trend/csv?choice=shipped')->assertOk()->getContent())->toContain('day,3')
        ->and($this->get(CHOICE_CARDS.'choice-trend/csv?choice=paid')->getContent())->toContain('day,6')
        ->and($this->get(CHOICE_CARDS.'choice-trend/csv')->getContent())->toContain('day,10');
});

it('saves a card choice through the testing kit', function () {
    LatheTest::dashboard('filtered-cards')->saveChoice('choice-trend', 'paid')->assertOk()->assertJsonPath('choice', 'paid');

    expect(UserPreference::where('key', 'widget-choice:dashboard:filtered-cards:choice-trend')->first()->value)->toBe(['choice' => 'paid']);
});
