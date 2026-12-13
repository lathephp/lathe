<?php

namespace Lathe\Tests\Feature\Query;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lenses\Lens;
use Lathe\Query\ResourceQuery;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Customer;

class ScopedReadingLens extends Lens
{
    public function fields(LatheRequest $request): array
    {
        return [Field::text('Name')->sortable()];
    }

    // Reads the query it is building, as m60's sort alias lookup once did through withOrdering().
    public static function query(LatheRequest $request, Builder $query): Builder
    {
        $request->attributes->get(ResourceQuery::class)->scoped();

        return $query;
    }
}

class ScopedReadingCustomers extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Customer::class)->title('name')->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::text('Name')];
    }
}

it('fails fast when the scoped query is read while it is built', function () {
    $request = LatheRequest::createFrom(Request::create('/lathe/api/resources/customers'));
    $query = (new ResourceQuery(new ScopedReadingCustomers, $request))->forLens(new ScopedReadingLens);

    expect(fn () => $query->scoped())->toThrow(\LogicException::class, 'scoped() was called while it builds');
});
