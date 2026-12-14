<?php

use Illuminate\Support\Facades\DB;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
});

function storeUser(string $email = 'admin@lathephp.com'): User
{
    return User::where('email', $email)->firstOrFail();
}

it('loads the defaults, saves a new name and reads it back from the settings table', function () {
    $this->actingAs(storeUser());

    $this->getJson('/lathe/api/pages/store-settings/settings')->assertOk()
        ->assertJsonPath('values', ['store_name' => 'Lathe Store', 'support_email' => 'support@lathephp.com']);

    $this->putJson('/lathe/api/pages/store-settings/settings', ['store_name' => 'Lathe Outlet', 'support_email' => 'help@lathephp.com'])
        ->assertOk()->assertExactJson(['saved' => true]);

    expect(DB::table('settings')->where('key', 'store_name')->value('value'))->toBe('Lathe Outlet');

    $this->getJson('/lathe/api/pages/store-settings/settings')->assertOk()
        ->assertJsonPath('values', ['store_name' => 'Lathe Outlet', 'support_email' => 'help@lathephp.com']);
});

it('answers 422 for an empty store name and keeps the saved one', function () {
    $this->actingAs(storeUser())->putJson('/lathe/api/pages/store-settings/settings', ['store_name' => ''])
        ->assertUnprocessable()->assertJsonValidationErrors(['store_name']);

    expect(DB::table('settings')->count())->toBe(0);
});

it('refuses the editor on the page and on both API verbs', function () {
    $this->actingAs(storeUser('editor@lathephp.com'));

    $this->get('/lathe/pages/store-settings')->assertForbidden();
    $this->getJson('/lathe/api/pages/store-settings/settings')->assertForbidden();
    $this->putJson('/lathe/api/pages/store-settings/settings', ['store_name' => 'Mine'])->assertForbidden();

    expect(DB::table('settings')->count())->toBe(0);
});

it('lists Store settings in the sidebar for the admin only', function () {
    $items = function (string $email) {
        $navigation = $this->actingAs(storeUser($email))->get('/lathe')->viewData('page')['props']['navigation'];

        return collect($navigation)->firstWhere('label', 'Configuration')['items'] ?? [];
    };

    expect($items('admin@lathephp.com'))->toBe([['label' => 'Store settings', 'href' => '/lathe/pages/store-settings', 'icon' => null]])
        ->and($items('editor@lathephp.com'))->toBe([]);
});

it('saves a cleared support email', function () {
    $this->actingAs(storeUser())->putJson('/lathe/api/pages/store-settings/settings', ['store_name' => 'Lathe Store', 'support_email' => ''])
        ->assertOk();

    expect(DB::table('settings')->where('key', 'support_email')->value('value'))->toBeNull();
});

it('answers 422 for a support email that is not an email and keeps the saved one', function () {
    $this->actingAs(storeUser());
    $this->putJson('/lathe/api/pages/store-settings/settings', ['store_name' => 'Lathe Store', 'support_email' => 'help@lathephp.com'])->assertOk();

    $this->putJson('/lathe/api/pages/store-settings/settings', ['store_name' => 'Lathe Store', 'support_email' => 'not-an-email'])
        ->assertUnprocessable()->assertJsonValidationErrors(['support_email']);

    expect(DB::table('settings')->where('key', 'support_email')->value('value'))->toBe('help@lathephp.com');
});
