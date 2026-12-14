<?php

use Inertia\Testing\AssertableInertia;
use Lathe\Lathe;
use Lathe\Tests\Fixtures\Pages\ClosedPreferences;
use Lathe\Tests\Fixtures\Pages\GuardedPreferences;
use Lathe\Tests\Fixtures\Pages\OptionalPreferences;
use Lathe\Tests\Fixtures\Pages\Preferences;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Preferences::reset();
    Lathe::registerPages(Preferences::class, ClosedPreferences::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('renders a settings page with settings true and a plain page without it', function () {
    $this->get('/lathe/pages/preferences')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
        ->component('Page', false)
        ->where('pageKey', 'preferences')
        ->where('title', 'Preferences')
        ->where('settings', true));

    $this->get('/lathe/pages/ui-gallery')->assertOk()->assertInertia(fn (AssertableInertia $page) => $page
        ->missing('settings'));
});

it('returns the fields, the layout and the loaded values', function () {
    $response = $this->getJson('/lathe/api/pages/preferences/settings')->assertOk();

    expect(array_keys($response->json()))->toBe(['fields', 'layout', 'values'])
        ->and(array_column($response->json('fields'), 'attribute'))->toBe(['store_name', 'items_per_page'])
        ->and(array_column($response->json('layout'), 'type'))->toBe(['panel', 'panel'])
        ->and($response->json('values'))->toBe(['store_name' => 'Lathe Store']);
});

it('saves the validated values once and answers saved', function () {
    $this->putJson('/lathe/api/pages/preferences/settings', ['store_name' => 'Lathe Outlet', 'items_per_page' => '25', 'intruder' => 'x'])
        ->assertOk()
        ->assertExactJson(['saved' => true]);

    expect(Preferences::$saves)->toBe([['store_name' => 'Lathe Outlet', 'items_per_page' => 25]]);

    $this->getJson('/lathe/api/pages/preferences/settings')->assertJsonPath('values.store_name', 'Lathe Outlet');
});

it('answers 422 under the field and saves nothing when a required value is empty', function () {
    $this->putJson('/lathe/api/pages/preferences/settings', ['store_name' => ''])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['store_name']);

    expect(Preferences::$saves)->toBe([]);
});

it('refuses a user the page hides on the web page and on both API verbs', function () {
    $this->get('/lathe/pages/closed-preferences')->assertForbidden();
    $this->getJson('/lathe/api/pages/closed-preferences/settings')->assertForbidden();
    $this->putJson('/lathe/api/pages/closed-preferences/settings', ['store_name' => 'Nope'])->assertForbidden();

    expect(Preferences::$saves)->toBe([]);
});

it('answers 404 for an unknown page, a plain page and 405 for other verbs', function () {
    $this->getJson('/lathe/api/pages/nope/settings')->assertNotFound();
    $this->getJson('/lathe/api/pages/ui-gallery/settings')->assertNotFound();
    $this->putJson('/lathe/api/pages/ui-gallery/settings', [])->assertNotFound();
    $this->postJson('/lathe/api/pages/preferences/settings', [])->assertStatus(405);
    $this->deleteJson('/lathe/api/pages/preferences/settings')->assertStatus(405);
});

it('rejects a number below its minimum with the message under that field', function () {
    $this->putJson('/lathe/api/pages/preferences/settings', ['store_name' => 'Lathe', 'items_per_page' => 0])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['items_per_page']);

    expect(Preferences::$saves)->toBe([]);
});

it('neither shows nor saves a field the user may not see, and saves no read-only field', function () {
    Lathe::registerPages(GuardedPreferences::class);

    $response = $this->getJson('/lathe/api/pages/guarded-preferences/settings')->assertOk();

    expect(array_column($response->json('fields'), 'attribute'))->toBe(['store_name', 'plan'])
        ->and($response->json('values'))->toBe(['store_name' => 'Lathe Store', 'plan' => 'pro']);

    $this->putJson('/lathe/api/pages/guarded-preferences/settings', ['store_name' => 'Lathe Outlet', 'api_secret' => 'forged', 'plan' => 'free'])->assertOk();

    expect(Preferences::$saves)->toBe([['store_name' => 'Lathe Outlet']]);
});

it('saves an optional text field cleared and a boolean never toggled, as the form sends them', function () {
    Lathe::registerPages(OptionalPreferences::class);

    $this->putJson('/lathe/api/pages/optional-preferences/settings', ['store_name' => 'Lathe Store', 'tagline' => null, 'open' => null])
        ->assertOk();

    expect(Preferences::$saves)->toBe([['store_name' => 'Lathe Store', 'tagline' => null, 'open' => false]]);
});

it('still refuses a text setting that is not a string and a boolean that is not true or false', function () {
    Lathe::registerPages(OptionalPreferences::class);

    $this->putJson('/lathe/api/pages/optional-preferences/settings', ['store_name' => 'Lathe Store', 'tagline' => ['x'], 'open' => 'maybe'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['tagline', 'open']);

    expect(Preferences::$saves)->toBe([]);
});
