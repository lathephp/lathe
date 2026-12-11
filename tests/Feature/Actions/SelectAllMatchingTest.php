<?php

namespace Lathe\Tests\Feature\Actions;

use Illuminate\Support\Facades\Gate;
use Lathe\Actions\Action;
use Lathe\Actions\Export\ExportAction;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Resources\Customer as CustomerResource;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

// Customers with a rename action and an export, so a select-all-matching run has a route to reach.
class CustomersWithActions extends CustomerResource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false);
    }

    public function actions(LatheRequest $request): array
    {
        return [ExportAction::make(), Action::make('Touch')->withUriKey('touch')];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    Lathe::registerResources(CustomersWithActions::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('refuses a select-all-matching descriptor on an action run', function () {
    $this->postJson('/lathe/api/resources/customers-with-actions/action', ['action' => 'touch', 'selection' => ['mode' => 'all'], 'fields' => []])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['selection'])
        ->assertJsonPath('errors.selection.0', 'This list cannot select every matching row.');
});

it('refuses a select-all-matching descriptor on an export run', function () {
    $this->postJson('/lathe/api/resources/customers-with-actions/action', ['action' => 'export', 'selection' => ['mode' => 'all'], 'fields' => []])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['selection']);
});

it('refuses a select-all-matching descriptor on a batch delete and deletes nothing', function () {
    $count = Customer::count();

    $this->deleteJson('/lathe/api/resources/customers/batch', ['selection' => ['mode' => 'all']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['selection']);

    expect(Customer::count())->toBe($count);
});

// The customer policy grants no delete, so these reach authorization (403) instead of a selection error.
it('still accepts the ticked ids', function () {
    $ids = Customer::query()->limit(2)->pluck('id')->all();

    $this->postJson('/lathe/api/resources/customers-with-actions/action', ['action' => 'touch', 'selection' => ['mode' => 'ids', 'ids' => $ids], 'fields' => []])
        ->assertJsonMissingValidationErrors(['selection']);
    $this->deleteJson('/lathe/api/resources/customers/batch', ['selection' => ['mode' => 'ids', 'ids' => $ids]])
        ->assertForbidden();
});

it('accepts select-all-matching on Orders', function () {
    $this->postJson('/lathe/api/resources/orders/action', ['action' => 'export', 'selection' => ['mode' => 'all'], 'fields' => []])
        ->assertJsonMissingValidationErrors(['selection']);
});

it('says so in the index payload definition', function () {
    $this->get('/lathe/resources/customers')->assertInertia(fn ($page) => $page->where('resource.definition.selectAllMatching', false));
    $this->get('/lathe/resources/orders')->assertInertia(fn ($page) => $page->where('resource.definition.selectAllMatching', true));
});
