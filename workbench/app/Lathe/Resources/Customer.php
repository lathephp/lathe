<?php

namespace Workbench\App\Lathe\Resources;

use Illuminate\Database\Eloquent\Builder;
use Lathe\Field\Condition;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Search\LikeSearch;
use Workbench\App\Models\Customer as CustomerModel;

class Customer extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(CustomerModel::class)
            ->group('Store')
            ->title('name')
            ->subtitle('email')
            ->searchable(['name', LikeSearch::contains('email')])
            ->globallySearchable()
            ->selectAllMatching(false)
            ->editIn('modal')
            ->icon('Users');
    }

    public function fields(LatheRequest $request): array
    {
        $company = Condition::field('type')->eq('company');

        return [
            Field::text('Name')->required()->inline(),
            Field::email('Email')->required()->rules('email', 'max:255', 'unique:customers,email,{{resourceId}}'),
            // The sum indexQuery() adds, so the list sorts by what each customer spent; beside
            // the name, it shows at 1280 without scrolling the table sideways.
            Field::currency('Spent', 'orders_sum_total_cents')->asMinorUnits()->sortable()->onlyOnIndex(),
            Field::country()->showWhenPeeking()->default('US')->displayUsingLabels(false),
            Field::select('State')->nullable()->hideFromIndex()->optionsFrom('country', [
                'US' => ['California', 'New York', 'Texas'],
                'BD' => ['Chittagong', 'Dhaka', 'Khulna'],
            ]),
            Field::select('Type')->options(['person' => 'Person', 'company' => 'Company'])->default('person')->hideFromIndex(),
            Field::text('Company name')->hideFromIndex()->visibleWhen($company)->requiredWhen($company),
            Field::keyValue('Details'),
            Field::text('VAT number', 'details->vat')->rules('max:20')->nullable()->inline(),
            Field::date('Since', 'details->since')->nullable()->sortable()->inline(),
            Field::badge('Labels', 'details->labels')->separator(','),
            Field::tags('Labels', 'details->labels')->separator(',')->onlyOnForms(),
            // The count opens Orders filtered to the customer.
            Field::hasMany('Orders')->withCount()->linkTo(fn (CustomerModel $customer) => '/'.trim(Lathe::path(), '/')."/resources/orders?filter[customer]={$customer->id}"),
        ];
    }

    public static function indexQuery(LatheRequest $request, Builder $query): Builder
    {
        return $query->withSum('orders', 'total_cents');
    }
}
