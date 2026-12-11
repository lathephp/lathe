<?php

use Lathe\Actions\Import\ImportAction;
use Lathe\Actions\Import\ImportColumn;
use Lathe\Actions\Import\RowCaster;
use Workbench\App\Lathe\Actions\ImportProducts;
use Workbench\App\Lathe\Resources\Product as ProductResource;

it('describes a sample file from the column examples', function () {
    $action = ImportProducts::make()->forResource(ProductResource::class);

    expect($action->jsonSerialize()['sample'])->toBe([
        'file' => 'products-sample.csv',
        'columns' => ['name', 'sku', 'price', 'released_on'],
        'example' => ['Desk lamp', 'LAMP-01', '24.99', '2026-03-08'],
    ]);
});

it('names the sample file import-sample.csv without a Resource and leaves an empty cell for a column with no example', function () {
    $action = ImportAction::make()->withColumns(ImportColumn::make('name')->example('Mug'), ImportColumn::make('note'));

    expect($action->jsonSerialize()['sample'])->toBe(['file' => 'import-sample.csv', 'columns' => ['name', 'note'], 'example' => ['Mug', '']]);
});

it('has no sample when no column has an example', function () {
    expect(ImportAction::make()->withColumns(ImportColumn::make('name'))->jsonSerialize())->not->toHaveKey('sample');
});

it('needs a mapped CSV column with requiredMapping() or a required rule', function () {
    expect(ImportColumn::make('sku')->requiredMapping()->jsonSerialize()['required'])->toBeTrue()
        ->and(ImportColumn::make('sku')->requiredMapping()->requiredMapping(false)->jsonSerialize()['required'])->toBeFalse()
        ->and(ImportColumn::make('sku')->rules('required')->jsonSerialize()['required'])->toBeTrue()
        ->and(ImportColumn::make('sku')->jsonSerialize()['required'])->toBeFalse();
});

it('splits a cell into a trimmed list without empty parts', function () {
    $caster = new RowCaster('UTC');
    $column = ImportColumn::make('colors')->array();

    expect($caster->cast($column, 'red, blue'))->toBe(['red', 'blue'])
        ->and($caster->cast($column, 'red,, blue ,'))->toBe(['red', 'blue'])
        ->and($caster->cast($column, ''))->toBe([])
        ->and($caster->cast(ImportColumn::make('colors')->array()->nullable(), ''))->toBe([])
        ->and($caster->cast(ImportColumn::make('colors')->array('|'), 'red|blue, green'))->toBe(['red', 'blue, green']);
});

it('splits the cell before castUsing', function () {
    $column = ImportColumn::make('colors')->array()->castUsing(fn (array $parts) => implode('+', $parts));

    expect((new RowCaster('UTC'))->cast($column, 'red, blue'))->toBe('red+blue');
});
