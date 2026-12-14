<?php

namespace Workbench\App\Lathe\Resources;

use Illuminate\Database\Eloquent\Model;
use Lathe\Actions\Export\ExportAction;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Lathe\Actions\ImportProducts;
use Workbench\App\Lathe\Actions\MoveToFirst;
use Workbench\App\Lathe\Fields\StarRating;
use Workbench\App\Lathe\Filters\PriceTier;
use Workbench\App\Lathe\Filters\ProductRules;
use Workbench\App\Models\Product as ProductModel;

class Product extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(ProductModel::class)
            ->group('Catalog')
            ->title('name')
            ->subtitle('sku')
            ->phoneCard(title: 'name', value: 'price_cents')
            ->searchable(['name', 'sku'])
            ->defaultSort('name')
            ->savedTabs()
            ->perPage([25, 50, 100, 'all'])
            ->icon('Package');
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Name')->required()->sortable()->limit(20),
            Field::belongsTo('Category'),
            Field::text('SKU', 'sku')->required()->immutable()->rules('max:16', 'unique:products,sku,{{resourceId}}'),
            Field::currency('Price', 'price_cents')->asMinorUnits()->required()->min(0)->sortable(),
            Field::date('Released', 'released_on')->nullable()->sortable()->inline(),
            Field::number('Reorder level')->min(0)->max(10)->step(1)->suffix('units')->required(),
            Field::number('Discount')->min(0)->max(100)->step(1)->suffix('%')->nullable(),
            StarRating::make('Rating')->rules('nullable', 'integer', 'between:1,5'),
            Field::textarea('Description')->onlyOnDetail(),
            Field::repeater('Specifications')->fields([
                Field::text('Name')->required(),
                Field::text('Value')->required(),
            ])->sortable()->confirmRemoval()->addButtonText('Add spec')->rowLabel('name', 'Spec #{{index}}'),
            Field::image('Photos', 'photos')->multiple(max: 5)->prunable()->hideFromIndex(),
            // Read from the Tags, so the Tags panel reloads it after each save there.
            Field::text('First tag', fn (Model $product) => $product instanceof ProductModel ? $product->tags()->orderByPivot('position')->orderBy('tags.id')->value('name') : null)->onlyOnDetail(),
            Field::morphToMany('Tags')->pivotFields([Field::number('Position')->min(0)->max(1000)->step(1)->rules('integer')->required()->inline()])->pivotActions(fn () => [MoveToFirst::make()])->refreshesRecord(),
            // The product's conversation: each comment with its author, newest last, and a composer.
            Field::morphMany('Comments')->asThread(author: 'user'),
        ];
    }

    public function filters(LatheRequest $request): array
    {
        return [new PriceTier, new ProductRules];
    }

    public function actions(LatheRequest $request): array
    {
        return [ExportAction::make(), ImportProducts::make()->forResource(static::class)];
    }
}
