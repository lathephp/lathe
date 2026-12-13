<?php

namespace Lathe\Tests\Feature\Layout;

use Illuminate\Http\Request;
use Lathe\Field\Field;
use Lathe\Field\FieldContext;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Layout\Grid;
use Lathe\Layout\Section;
use Lathe\Layout\Tab;
use Lathe\Layout\TabGroup;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Order;
use Workbench\Database\Seeders\DemoSeeder;

/** Returns whatever items the test hands it. */
class HiddenSectionOrder extends Resource
{
    /** @param list<mixed> $items */
    public function __construct(private array $items = [])
    {
        parent::__construct();
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Order::class)->title('number')->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return $this->items;
    }
}

/**
 * @param  list<mixed>  $items
 * @return list<array<string, mixed>>
 */
function hiddenSectionLayout(array $items, FieldContext $context = FieldContext::Detail): array
{
    $request = LatheRequest::createFrom(Request::create('/lathe/api/resources/hidden-section-orders'));

    /** @var list<array<string, mixed>> */
    return json_decode((string) json_encode((new HiddenSectionOrder($items))->layoutFor($context, $request, Order::findOrFail(12))), true);
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
});

it('draws no panel for a first section whose fields all hide for the record, and gives the toolbar to the next', function () {
    $layout = hiddenSectionLayout([
        Section::make('Gone', [
            Field::make('Number')->hideFromDetail(fn (Order $record) => $record->getKey() === 12),
            Field::make('Status')->canSee(fn () => false),
        ]),
        Section::make('Dates', [Field::make('Placed At')]),
    ]);

    expect(array_column($layout, 'attribute'))->toBe(['dates'])
        ->and($layout[0]['toolbar'])->toBeTrue();
});

it('draws no panel for a section hidden from the record page', function () {
    $layout = hiddenSectionLayout([
        Section::make('Money', [Field::make('Total Cents')])->hideFromDetail(fn (Order $record, LatheRequest $request) => $record->getKey() === 12),
        Section::make('Shown', [Field::make('Number')])->hideFromDetail(fn (Order $record) => $record->getKey() !== 12),
        Section::make('Always', [Field::make('Status')])->hideFromDetail(),
    ]);

    expect(array_column($layout, 'attribute'))->toBe(['shown'])
        ->and($layout[0]['toolbar'])->toBeTrue();
});

it('drops an empty panel inside a grid and inside a tab', function () {
    $layout = hiddenSectionLayout([
        Grid::make(2)->schema([
            Section::make('Hidden', [Field::make('Number')])->hideFromDetail(),
            Section::make('Kept', [Field::make('Status')]),
        ]),
        TabGroup::make('Pages', Tab::make('Notes', [
            Section::make('Notes hidden', [Field::make('Placed At')])->hideFromDetail(),
            Section::make('Notes kept', [Field::make('Created At')]),
        ])),
    ]);

    expect(array_column($layout[0]['items'], 'attribute'))->toBe(['kept'])
        ->and($layout[0]['items'][0]['toolbar'])->toBeTrue()
        ->and(array_column($layout[1]['tabs'][0]['items'], 'attribute'))->toBe(['notes-kept']);
});

it('keeps a hidden section on the edit form', function () {
    $layout = hiddenSectionLayout([Section::make('Money', [Field::make('Total Cents')])->hideFromDetail()], FieldContext::Update);

    expect(array_column($layout, 'fields', 'attribute'))->toBe(['money' => ['total_cents']]);
});
