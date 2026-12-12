<?php

namespace Workbench\App\Lathe\Filters;

use Lathe\Filters\RuleFilter;
use Lathe\Filters\Rules\Constraint;
use Lathe\Http\Requests\LatheRequest;

/**
 * Products by rules over their name, SKU, price, release date and category.
 */
class ProductRules extends RuleFilter
{
    public function constraints(LatheRequest $request): array
    {
        return [
            Constraint::text('Name'),
            Constraint::text('SKU', 'sku'),
            Constraint::number('Price', 'price_cents')->currency('USD')->asMinorUnits(),
            Constraint::date('Released', 'released_on'),
            Constraint::text('Category', 'category.name'),
        ];
    }
}
