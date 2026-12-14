<?php

namespace Lathe\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Lathe\Dashboards\DashboardRegistry;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Widgets\WidgetList;

/**
 * The signed-in user's saved choice of one card of a dashboard. The route names no user, so each
 * user writes only their own row.
 */
class WidgetChoiceController
{
    public function __construct(protected DashboardRegistry $dashboards)
    {
        //
    }

    /**
     * Unknown keys, and a card with no choices, answer 404; a dashboard or card the user may not
     * see answers 403; a choice outside the card's options answers 422.
     */
    public function update(LatheRequest $request, string $dashboard, string $widget): JsonResponse
    {
        $found = $this->dashboards->forKey($dashboard);

        abort_if($found === null, 404);
        abort_unless($found->authorize($request), 403);

        $card = (new WidgetList($found->widgets($request), $found::class))->find($widget);

        abort_if($card === null || ! $card->hasChoices() || $card->isOnlyOnDetail(), 404);
        abort_unless($card->authorize($request), 403);

        $choice = $card->validatedChoice($request->input('choice'));
        $card->saveChoice($request, 'dashboard:'.$dashboard, $choice);

        return new JsonResponse(['choice' => $choice]);
    }
}
