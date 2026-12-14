<?php

namespace Lathe\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Lathe\Dashboards\Dashboard;
use Lathe\Dashboards\DashboardFilters;
use Lathe\Dashboards\DashboardRegistry;
use Lathe\Enums\CardWidth;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Menu\Navigation;
use Lathe\Preferences\DashboardLayout;
use Lathe\Preferences\UserPreference;
use Lathe\Widgets\Widget;
use Lathe\Widgets\WidgetList;

class DashboardController
{
    public function __construct(protected DashboardRegistry $dashboards)
    {
        //
    }

    /**
     * The panel home: the dashboard at the key main. A user who may not see it goes to the first
     * dashboard they may see, else the first sidebar page they may open, else gets a 403.
     */
    public function __invoke(LatheRequest $request): Response|RedirectResponse
    {
        if ($this->dashboards->main()->authorize($request)) {
            return $this->page($request, 'main');
        }

        $root = '/'.trim(Lathe::path(), '/');
        $first = $this->dashboards->authorized($request)[0] ?? null;
        $href = $first !== null ? $root.'/'.$first->path() : app(Navigation::class)->firstHref($request);

        abort_if($href === null, 403);

        return redirect($href);
    }

    public function page(LatheRequest $request, string $dashboard): Response
    {
        $found = $this->find($request, $dashboard);
        $visible = (new WidgetList($found->widgets($request), $found::class))->visible($request);
        [$widgets, $hidden, $widths] = $this->arrange($request, $found, $visible);

        // The cards read their values from the widget endpoints, so a return visit can serve them from the browser's cache.
        return Inertia::render('Dashboard', [
            'dashboard' => [...$found->payload(), 'range' => $found->selectedRange($request), 'customized' => $widths !== null, ...$this->filters($request, $found)],
            'widgets' => array_map(fn (Widget $widget) => $this->descriptor($request, $found, $widget, $widths), $widgets),
            'hiddenWidgets' => array_map(fn (Widget $widget) => $this->descriptor($request, $found, $widget, $widths), $hidden),
        ]);
    }

    /**
     * The filter fields with their values, or nothing for a dashboard with no filters. A forged
     * value answers 422: an Inertia visit would turn a validation error into a redirect.
     *
     * @return array{filters?: list<array<string, mixed>>, filterValues?: array<string, mixed>}
     */
    protected function filters(LatheRequest $request, Dashboard $dashboard): array
    {
        $filters = new DashboardFilters($dashboard, $request);

        if ($filters->fields() === []) {
            return [];
        }

        try {
            $values = $filters->resolved();
        } catch (ValidationException) {
            abort(422);
        }

        return ['filters' => $filters->schemas($values), 'filterValues' => $values];
    }

    /**
     * The widgets to show and the ones the user hid, with the saved width of each by uriKey. With
     * no saved layout, or a dashboard that is not customizable, that is the code's order and widths.
     *
     * @param  list<Widget>  $visible
     * @return array{0: list<Widget>, 1: list<Widget>, 2: array<string, string>|null}
     */
    protected function arrange(LatheRequest $request, Dashboard $dashboard, array $visible): array
    {
        $saved = $dashboard->isCustomizable()
            ? UserPreference::where('user_id', UserPreference::userId($request))->where('key', DashboardLayout::key($dashboard::uriKey()))->first()
            : null;

        if ($saved === null) {
            return [$visible, [], null];
        }

        $byKey = [];

        foreach ($visible as $widget) {
            $byKey[$widget::uriKey()] = $widget;
        }

        $shown = $hidden = $widths = [];

        foreach (DashboardLayout::age($saved->value, DashboardLayout::codeWidths($visible)) as $entry) {
            $widths[$entry['uriKey']] = $entry['width'];

            if ($entry['hidden']) {
                $hidden[] = $byKey[$entry['uriKey']];
            } else {
                $shown[] = $byKey[$entry['uriKey']];
            }
        }

        return [$shown, $hidden, $widths];
    }

    /**
     * The card's descriptor at its saved width, laid over a copy so the widget keeps its code width.
     *
     * @param  array<string, string>|null  $widths
     * @return array<string, mixed>
     */
    protected function descriptor(LatheRequest $request, Dashboard $dashboard, Widget $widget, ?array $widths): array
    {
        $width = $widths[$widget::uriKey()] ?? null;
        $descriptor = $widget->descriptor();

        // The user's saved pick over the default, one lookup for a card that has choices.
        if ($widget->hasChoices()) {
            $descriptor['choice'] = $widget->savedChoice($request, 'dashboard:'.$dashboard::uriKey());
        }

        return $width === null
            ? $descriptor
            : [...$descriptor, 'width' => $width, 'columns' => CardWidth::from($width)->columns()];
    }

    public function index(Request $request): JsonResponse
    {
        return new JsonResponse([
            'dashboards' => array_map(fn (Dashboard $dashboard) => $dashboard->payload(), $this->dashboards->authorized($request)),
        ]);
    }

    public function show(Request $request, string $dashboard): JsonResponse
    {
        return new JsonResponse(['dashboard' => $this->find($request, $dashboard)->payload()]);
    }

    /**
     * Unknown keys answer 404; a dashboard the user may not see answers 403.
     */
    protected function find(Request $request, string $uriKey): Dashboard
    {
        $dashboard = $this->dashboards->forKey($uriKey);

        abort_if($dashboard === null, 404);
        abort_unless($dashboard->authorize($request), 403);

        return $dashboard;
    }
}
