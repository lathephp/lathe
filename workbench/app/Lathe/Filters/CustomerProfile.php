<?php

namespace Workbench\App\Lathe\Filters;

use Illuminate\Database\Eloquent\Builder;
use Lathe\Field\Field;
use Lathe\Filters\FormFilter;
use Lathe\Http\Requests\LatheRequest;

/**
 * Orders by where their customer is and whether it is a person or a company.
 */
class CustomerProfile extends FormFilter
{
    public function name(): string
    {
        return 'Customer profile';
    }

    public function key(): string
    {
        return 'customer-profile';
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::select('Country')->options([
                'US' => 'United States',
                'GB' => 'United Kingdom',
                'DE' => 'Germany',
                'FR' => 'France',
                'NL' => 'Netherlands',
                'SE' => 'Sweden',
                'CA' => 'Canada',
                'AU' => 'Australia',
                'JP' => 'Japan',
                'BR' => 'Brazil',
            ]),
            Field::select('Type')->options(['person' => 'Person', 'company' => 'Company']),
        ];
    }

    public function apply(LatheRequest $request, Builder $query, mixed $value): Builder
    {
        return $query->whereHas('customer', function (Builder $customer) use ($value) {
            foreach ($value as $attribute => $input) {
                $customer->where($customer->qualifyColumn($attribute), $input);
            }
        });
    }

    /**
     * "Customer: US companies", or the country or the type alone.
     *
     * @param  array<string, string>  $value
     */
    public function indicate(mixed $value): ?string
    {
        $type = match ($value['type'] ?? null) {
            'company' => 'companies',
            'person' => 'people',
            default => null,
        };
        $parts = array_filter([$value['country'] ?? null, $type]);

        return $parts === [] ? null : 'Customer: '.implode(' ', $parts);
    }
}
