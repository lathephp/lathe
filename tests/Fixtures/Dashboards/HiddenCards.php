<?php

namespace Lathe\Tests\Fixtures\Dashboards;

use Illuminate\Http\Request;

/**
 * The FilteredCards dashboard with its cards, which no user may see.
 */
class HiddenCards extends FilteredCards
{
    public function authorize(Request $request): bool
    {
        return false;
    }
}
