<?php

namespace Lathe\Tests\Feature\Query;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lenses\Lens;
use Lathe\Query\Selection;
use Lathe\Query\SelectionResolver;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Customer;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class SelfOrderedCustomerLens extends Lens
{
    public function fields(LatheRequest $request): array
    {
        return [Field::text('Name')->sortable()];
    }

    public static function query(LatheRequest $request, Builder $query): Builder
    {
        return static::withOrdering($request, $query);
    }
}

class SelfOrderedLensCustomers extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Customer::class)->title('name')->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::text('Name')->sortable()];
    }

    public function lenses(LatheRequest $request): array
    {
        return [new SelfOrderedCustomerLens];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

// Bulk actions page the selection by key, so the list's sort must not reach their query.
it('walks every selected row once in a lens that orders itself, sorted or not', function (?string $sort) {
    $lensKey = (new SelfOrderedCustomerLens)->uriKey();
    $request = LatheRequest::createFrom(Request::create('/lathe/api/resources/customers/action', 'POST'));
    $resolver = new SelectionResolver(new SelfOrderedLensCustomers, $request, Selection::fromArray(['mode' => 'all', 'lens' => $lensKey, 'sort' => $sort]));
    $ids = $resolver->lazy(200)->map(fn ($m) => (int) $m->getKey())->all();
    expect(count($ids))->toBe(DB::table('customers')->count())->and(count(array_unique($ids)))->toBe(count($ids));
})->with([null, 'name']);
