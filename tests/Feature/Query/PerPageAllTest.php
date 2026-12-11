<?php

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Inertia\Testing\AssertableInertia;
use Lathe\Exceptions\InvalidConfigurationException;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Lenses\Lens;
use Lathe\Query\CountStrategy;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Resources\Product;
use Workbench\App\Models\Product as ProductModel;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    Lathe::registerResources(PerPageAllCappedProducts::class, PerPageAllPlainProducts::class, PerPageAllLensProducts::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/** Products counted up to 50 rows, below the 500 the demo seeds. */
class PerPageAllCappedProducts extends Product
{
    public static function uriKey(): string
    {
        return 'per-page-all-capped-products';
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false)->countStrategy(CountStrategy::Capped, 50);
    }
}

/** Products that offer 10 or 20 rows a page and no All. */
class PerPageAllPlainProducts extends Product
{
    public static function uriKey(): string
    {
        return 'per-page-all-plain-products';
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false)->perPage([10, 20]);
    }
}

/** Products, All included, with a lens that names no page sizes of its own. */
class PerPageAllLensProducts extends Product
{
    public static function uriKey(): string
    {
        return 'per-page-all-lens-products';
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->canonical(false)->allowAll();
    }

    public function lenses(LatheRequest $request): array
    {
        return [new PerPageAllProductsLens];
    }
}

class PerPageAllProductsLens extends Lens
{
    public function fields(LatheRequest $request): array
    {
        return [Field::make('Name')];
    }

    public static function query(LatheRequest $request, Builder $query): Builder
    {
        return $query;
    }
}

/**
 * The LIMIT of every query a request runs.
 *
 * @return list<int>
 */
function limitsDuring(Closure $request): array
{
    $limits = [];
    DB::listen(function ($event) use (&$limits) {
        if (preg_match_all('/limit (\d+)/', $event->sql, $matches) > 0) {
            array_push($limits, ...array_map('intval', $matches[1]));
        }
    });
    $request();

    return $limits;
}

/** A Resource built with the page sizes its subclass names. */
abstract class PerPageAllProbe extends Resource
{
    /** @var list<int|'all'> */
    protected static array $options = [];

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(ProductModel::class)->canonical(false)->perPage(static::$options);
    }

    public function fields(LatheRequest $request): array
    {
        return [];
    }
}

class PerPageAllLastProbe extends PerPageAllProbe
{
    protected static array $options = [25, 'all'];
}

class PerPageAllZeroProbe extends PerPageAllProbe
{
    protected static array $options = [0, 'all'];
}

class PerPageAllWideProbe extends PerPageAllProbe
{
    protected static array $options = [25, 101];
}

class PerPageAllFirstProbe extends PerPageAllProbe
{
    protected static array $options = ['all', 25];
}

/** All on a list that never selects all matching, whose ticked All page goes by id. */
class PerPageAllNoMatchingProbe extends PerPageAllProbe
{
    protected static array $options = [25, 'all'];

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->selectAllMatching(false);
    }
}

class PerPageAllNoMatchingSmallProbe extends PerPageAllNoMatchingProbe
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return parent::configure($definition)->countStrategy(CountStrategy::Capped, 1000);
    }
}

it('offers All among the Products page sizes', function () {
    expect($this->getJson('/lathe/api/resources/products')->assertOk()->json('resource.perPageOptions'))
        ->toBe([25, 50, 100, 'all']);
});

it('lists every product on one page for per_page=all, reading at most the cap', function () {
    $json = null;
    $limits = limitsDuring(function () use (&$json) {
        $json = $this->getJson('/lathe/api/resources/products?per_page=all')->assertOk()->json();
    });

    expect($json['table']['rows'])->toHaveCount(500)
        ->and($json['state']['perPage'])->toBe('all')
        ->and($json['state']['page'])->toBe(1)
        ->and($json['state']['hasMorePages'])->toBeFalse()
        ->and(max($limits))->toBeLessThanOrEqual(10001)
        ->and($limits)->toContain(10000)
        ->and(array_count_values($limits)[10001] ?? 0)->toBe(1);
});

it('lists every searched product for per_page=all', function () {
    $json = $this->getJson('/lathe/api/resources/products?per_page=all&q=SKU-0004')->assertOk()->json();

    expect($json['table']['rows'])->toHaveCount(10)
        ->and($json['state']['perPage'])->toBe('all')
        ->and($json['state']['hasMorePages'])->toBeFalse();
});

it('counts once for All on the index page, the parameter check reading no rows', function () {
    $page = null;
    $limits = limitsDuring(function () use (&$page) {
        $page = $this->get('/lathe/resources/products?per_page=all')->assertOk();
    });

    $page->assertInertia(fn (AssertableInertia $inertia) => $inertia
        ->component('Resources/Index', shouldExist: false)
        ->has('table.rows', 500)
        ->where('state.perPage', 'all'));
    expect(array_count_values($limits)[10001] ?? 0)->toBe(1);
});

it('falls back to the first size when more rows match than the cap', function () {
    $json = null;
    $limits = limitsDuring(function () use (&$json) {
        $json = $this->getJson('/lathe/api/resources/per-page-all-capped-products?per_page=all')->assertOk()->json();
    });

    expect($json['table']['rows'])->toHaveCount(25)
        ->and($json['state']['perPage'])->toBe(25)
        ->and($json['state']['hasMorePages'])->toBeTrue()
        ->and(max($limits))->toBe(51);
});

it('falls back to the first size on a Resource that does not offer All', function () {
    $json = $this->getJson('/lathe/api/resources/per-page-all-plain-products?per_page=all')->assertOk()->json();

    expect($json['table']['rows'])->toHaveCount(10)
        ->and($json['state']['perPage'])->toBe(10)
        ->and($json['resource']['perPageOptions'])->toBe([10, 20]);
});

it('still refuses a page size that is not a number or all', function () {
    $this->getJson('/lathe/api/resources/products?per_page=abc')->assertUnprocessable()->assertJsonValidationErrors('per_page');
});

it('keeps a relation panel to whole-number page sizes', function () {
    $json = $this->getJson('/lathe/api/resources/collections/1/products?per_page=all')->assertOk()->json();

    expect($json['perPage'])->toBe(25)
        ->and($json['perPageOptions'])->toBe([25, 50, 100]);
});

it('keeps a lens to whole-number page sizes', function () {
    $json = $this->getJson('/lathe/api/resources/per-page-all-lens-products/lenses/per-page-all-products-lens?per_page=all')->assertOk()->json();

    expect($json['resource']['perPageOptions'])->toBe([25, 50, 100])
        ->and($json['state']['perPage'])->toBe(25)
        ->and($json['table']['rows'])->toHaveCount(25);
});

it('accepts all among a Resource page sizes at boot', function () {
    expect(PerPageAllLastProbe::make()->definition()->getPerPage())->toBe([25, 'all']);
});

it('refuses a page size of 0, above the maximum, or all first', function (string $probe, string $message) {
    expect(fn () => $probe::make()->definition())->toThrow(InvalidConfigurationException::class, $message);
})->with([
    [PerPageAllZeroProbe::class, 'PerPageAllZeroProbe: perPage: every value must be an integer from 1 to 100 or all; got 0.'],
    [PerPageAllWideProbe::class, 'PerPageAllWideProbe: perPage: every value must be an integer from 1 to 100 or all; got 101.'],
    [PerPageAllFirstProbe::class, 'PerPageAllFirstProbe: perPage: the first value is the default page size and must be an integer; got all.'],
    [PerPageAllNoMatchingProbe::class, 'PerPageAllNoMatchingProbe: perPage: all with selectAllMatching(false) needs a count cap of at most 1000, the most ids a selection may name, since a ticked All page sends its rows by id; got 10000.'],
]);

it('accepts All on a list that never selects all matching while its count cap fits the id list', function () {
    expect(PerPageAllNoMatchingSmallProbe::make()->definition()->getPerPage())->toBe([25, 'all']);
});
