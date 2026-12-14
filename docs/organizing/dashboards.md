---
title: Dashboards
description: Build dashboards of widget cards, register them, and set their name, icon, refresh button and access.
order: 1
---

# Dashboards

A dashboard is a named page of [widgets](widgets.md). It gives you a high-level view of the numbers that matter in your app. Lathe ships one dashboard, `Main`, and you can add as many more as you need.

## The Main dashboard

`Main` is the home page of the panel, at `/lathe`. It shows as "Dashboard" in the sidebar and has no widgets. `lathe:install` writes `app/Lathe/Dashboards/Main.php` for you. Fill in its `widgets()` method to give the home page some cards:

```php
<?php

namespace App\Lathe\Dashboards;

use App\Lathe\Widgets\NewUsers;
use App\Lathe\Widgets\OrdersPerDay;
use Lathe\Dashboards\Main as Dashboard;
use Lathe\Http\Requests\LatheRequest;

class Main extends Dashboard
{
    public function widgets(LatheRequest $request): array
    {
        return [
            NewUsers::make(),
            OrdersPerDay::make()->fullWidth(),
        ];
    }
}
```

> Note: `Main` overrides `name()` to return "Dashboard". Override `name()` again in your class to change it.

## Create a dashboard

Run the generator:

```bash
php artisan lathe:dashboard UserInsights
```

It writes `app/Lathe/Dashboards/UserInsights.php`. A dashboard extends `Lathe\Dashboards\Dashboard` and returns its widgets from `widgets()`:

```php
<?php

namespace App\Lathe\Dashboards;

use App\Lathe\Widgets\NewUsers;
use App\Lathe\Widgets\UsersByPlan;
use Lathe\Dashboards\Dashboard;
use Lathe\Http\Requests\LatheRequest;

class UserInsights extends Dashboard
{
    public function widgets(LatheRequest $request): array
    {
        return [
            NewUsers::make(),
            UsersByPlan::make(),
        ];
    }
}
```

Lathe calls `widgets()` only when someone opens this dashboard, so a heavy list does not slow the other pages.

## Register a dashboard

Register your dashboards in the `registerDashboards()` method of `app/Providers/LatheServiceProvider.php`:

```php
use App\Lathe\Dashboards\Main;
use App\Lathe\Dashboards\UserInsights;
use Lathe\Lathe;

protected function registerDashboards(): void
{
    Lathe::registerDashboards(Main::class, UserInsights::class);
}
```

`registerDashboards()` takes class names or instances. A registered dashboard appears in the sidebar under "Dashboards". If you register no dashboard with the key `main`, Lathe uses its built-in empty `Main`.

Two dashboards must not share a key. If they do, Lathe stops with an error that names both classes. Override `uriKey()` on one of them to fix it.

## Name and URL

The name comes from the class name. `UserInsights` becomes "User Insights". Override `name()` to change it:

```php
public function name(): string
{
    return 'User analytics';
}
```

The URL key is the kebab-case class name, so `UserInsights` lives at `/lathe/dashboards/user-insights`. Override the static `uriKey()` to change it. The key `main` is special: that dashboard lives at the panel home.

```php
public static function uriKey(): string
{
    return 'user-analytics';
}
```

## Description, icon and refresh button

A description shows under the dashboard title. An icon shows in the sidebar and beside the title. A refresh button reloads every card at once. Set each with a PHP attribute on the class:

```php
use Lathe\Attributes\Dashboard\Description;
use Lathe\Attributes\Dashboard\Icon;
use Lathe\Attributes\Dashboard\ShowRefreshButton;
use Lathe\Dashboards\Dashboard;
use Lathe\Enums\Icon as IconName;

#[Icon(IconName::Users)]
#[Description('Watch user growth and engagement.')]
#[ShowRefreshButton]
class UserInsights extends Dashboard
{
    // ...
}
```

Or use the matching methods when you register the dashboard:

```php
Lathe::registerDashboards(
    UserInsights::make()
        ->icon(IconName::Users)
        ->description('Watch user growth and engagement.')
        ->showRefreshButton(),
);
```

| Attribute | Method | Effect |
|-----------|--------|--------|
| `#[Icon(Icon)]` | `icon(Icon $icon)` | The sidebar and title icon |
| `#[Description(string)]` | `description(string $text)` | The line under the title |
| `#[ShowRefreshButton]` | `showRefreshButton()` | A button that reloads every card |

## The range

The header holds one range picker, and every card on the dashboard shows the range it picks. It offers 7 days, 30 days and 12 months, opens on 30 days, and keeps the choice in the URL as `?range=365`. Override `ranges()` to offer other day counts:

```php
public function ranges(): array
{
    return [7 => '7 days', 90 => '90 days'];
}
```

A card shows the picked range when its own `ranges()` has that key. A card without it shows its default range and says which one, such as "Last 30 days" beside a value card's number. A card with no `ranges()` at all, such as a bar or partition card, gets the picked range as `$request->query('range')` and decides what it means. Return an empty array to hide the picker.

## Filters

A dashboard may declare filter fields. Return them from `filters()`, here a country and a status:

```php
use Lathe\Field\Field;

public function filters(LatheRequest $request): array
{
    return [
        Field::country(),
        Field::multiSelect('Status')->options([
            'pending' => 'Pending',
            'paid' => 'Paid',
            'shipped' => 'Shipped',
            'cancelled' => 'Cancelled',
        ]),
    ];
}
```

The page names the values in the URL as `dashboard[attribute]`, such as `?dashboard[country]=US&dashboard[status][]=paid`. Each value is checked by its field's own rules, so a country that does not exist, a status outside the options, a status named twice, a list for a field that takes one value, or a key no field owns answers 422. An empty value is the same as none.

The dashboard page sends the fields as `dashboard.filters`, each with its current `value`, and the values that hold something as `dashboard.filterValues`. A dashboard with no `filters()` sends neither.

When the URL names no filters, the page uses the ones the user saved, else each field's `default()`. A user saves their own through `PUT` on `api/dashboards/{dashboard}/filters`, and clears them with an empty `filters` or with `DELETE` on the same route:

```json
{"filters": {"country": "US", "status": ["paid", "shipped"]}}
```

The `PUT` answers 422 under the field's key for a value that field refuses. A saved value the fields no longer accept is left out of the page. The saved values are stored per user in the `lathe_user_preferences` table, and only the page visit reads them: the widget endpoints do not.

### The filter bar

The page draws the fields in a bar under the header, above the cards, with a Clear filters button once one holds a value. A pick goes into the URL (`dashboard[country]=DE`) without a page visit and is saved for the user. The cards that read the changed values reload, keeping the picked range, and the others stay as they are. Opening a dashboard whose URL names no filters shows the user's saved ones and puts them in the URL. Customize mode hides the bar.

### A card reads the filters

A card names the filter keys it reads with `readsDashboardFilters()` and reads each with `$request->dashboardFilter()`:

```php
class Revenue extends ValueWidget
{
    public function __construct()
    {
        parent::__construct();

        $this->readsDashboardFilters('country', 'status');

        // The country is read through the customers table, so a write to it refreshes the card.
        $this->cacheTags(['customers']);
    }

    public function calculate(LatheRequest $request): mixed
    {
        $country = $request->dashboardFilter('country');
        $statuses = $request->dashboardFilter('status', []);

        return $this->sum($request, Order::query()
            ->when($country, fn ($query) => $query->whereHas('customer', fn ($customers) => $customers->where('country', $country)))
            ->when($statuses, fn ($query) => $query->whereIn('status', $statuses)), 'total_cents', 'placed_at');
    }
}
```

`dashboardFilter()` gives `$default` (null unless you pass one) when the dashboard has no value for that key, and when the card is not on a dashboard, such as the same card on a Resource page or a lens. It throws a `LogicException` that names the card for a key the card did not declare. A card that declares nothing never sees the filters and keeps its figures.

A card's value request takes the values from the `dashboard[...]` query, checked as the page checks them: a forged one answers 422 and the card is not calculated. The value request does not read the user's saved values, and a request with no `dashboard` query is unfiltered. The card's descriptor lists the keys it reads as `dashboardFilters`, and only when there are some. A change of range keeps the filters: the card gets both.

## Each user's layout

Every dashboard is customizable. A user can save their own order, size and hidden cards, and reset to the layout in your code. The layout is stored per user in the `lathe_user_preferences` table, through `PUT` and `DELETE` on `api/dashboards/{dashboard}/layout`. The `PUT` body lists the cards in order:

```json
{"widgets": [{"uriKey": "revenue", "width": "1/2", "hidden": false}]}
```

A width is a `CardWidth` value: `1/4`, `1/3`, `1/2`, `2/3`, `3/4` or `full`. A card you remove from code drops out of a saved layout, and a card you add shows at the end, at its code width. Two saves in a row both succeed, and the last one wins.

Turn it off for a dashboard with `customizable(false)`. The layout routes then answer 403 and any saved layout is ignored:

```php
Lathe::registerDashboards(Finance::make()->customizable(false));
```

### Customize

On the page, a user presses Customize to change their layout. Each card shows a drag handle and a ⋯ menu with five sizes (Small, Medium, Large, Wide and Full) and Hide from this dashboard. A card moves by dragging its handle, or with the keyboard: focus the handle, press Space, move it with the arrow keys and press Space again. The Add a widget panel lists the hidden cards, and Add puts one at the end of the page. Save layout stores the layout for that user, Cancel drops the changes, and Reset to default deletes the saved layout. A dashboard with `customizable(false)` has no Customize button.

## The sidebar entry

Each dashboard adds its own link to the sidebar through its `menu()` method. Override it to change that link, for example to add a badge:

```php
use Lathe\Http\Requests\LatheRequest;
use Lathe\Menu\MenuItem;

public function menu(LatheRequest $request): MenuItem
{
    return parent::menu($request)->badge('New');
}
```

[Menus](menus.md) covers badges and the rest of the sidebar.

## Authorization

Hide a dashboard from some users with `canSee()` or `canSeeWhen()`:

```php
Lathe::registerDashboards(
    Main::make(),
    UserInsights::make()->canSee(fn ($request) => $request->user()->is_admin),
    Finance::make()->canSeeWhen('viewFinance'),
);
```

`canSeeWhen()` checks a Gate ability for the signed-in panel user. A dashboard the user may not see leaves the sidebar, and opening its URL by hand is refused.

A user who may not see `Main` still opens `/lathe` without an error. Lathe sends them to the first dashboard they may see, else to the first sidebar page they may open. A user who may open nothing gets the 403 page. Signing in, the brand link and starting or stopping an impersonation all land at `/lathe`, so they follow the same path.

## What you see

After you register a dashboard, the sidebar lists it under "Dashboards" with its icon. Opening it shows its title, the optional description line, and a grid of cards that fill in as their numbers arrive. With the refresh button on, each card shows a loading skeleton and then its new value when you click it.
