<?php

namespace Lathe\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Validator;
use Lathe\Dashboards\Dashboard;
use Lathe\Dashboards\DashboardFilters;
use Lathe\Dashboards\DashboardRegistry;
use Lathe\Http\Requests\LatheRequest;

/**
 * The signed-in user's saved filters of a dashboard. The route names no user, so each user writes only their own row.
 */
class DashboardFiltersController
{
    public function __construct(protected DashboardRegistry $dashboards)
    {
        //
    }

    public function update(LatheRequest $request, string $dashboard): JsonResponse
    {
        $found = $this->find($request, $dashboard);

        Validator::make($request->all(), ['filters' => ['present', 'array']])->validate();

        $filters = new DashboardFilters($found, $request);
        $values = $filters->validated($request->array('filters'));
        $filters->save($values);

        return new JsonResponse(['filters' => $values]);
    }

    public function destroy(LatheRequest $request, string $dashboard): Response
    {
        (new DashboardFilters($this->find($request, $dashboard), $request))->save([]);

        return new Response(null, 204);
    }

    /**
     * Unknown keys answer 404; a dashboard the user may not see answers 403.
     */
    protected function find(LatheRequest $request, string $uriKey): Dashboard
    {
        $dashboard = $this->dashboards->forKey($uriKey);

        abort_if($dashboard === null, 404);
        abort_unless($dashboard->authorize($request), 403);

        return $dashboard;
    }
}
