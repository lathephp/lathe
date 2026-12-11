---
title: Defining resources
description: Define a Resource for an Eloquent model, register it, and set how its index, forms and sidebar entry behave.
order: 1
---

# Defining resources

A Resource connects one Eloquent model to the panel. It lists the model's fields, and Lathe builds the index table, the detail page and the create and edit forms from them.

## Generate a Resource

Run the generator with the Resource name:

```bash
php artisan lathe:resource Post
```

This writes `app/Lathe/Resources/Post.php` and, when the model has none, `app/Policies/PostPolicy.php`. If the model does not exist yet, the command warns you. Create it before you open the Resource.

> Note: Eight names are reserved and the command refuses them: Action, Dashboard, Field, Filter, Lens, Plugin, Resource and Widget.

The generated class is the smallest working Resource:

```php
<?php

namespace App\Lathe\Resources;

use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;

class Post extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(\App\Models\Post::class)->title('name');
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::make('Name'),
        ];
    }
}
```

`configure()` describes the Resource: its model, its title and its settings. `fields()` lists what the user sees and edits. A fuller version adds a title, search columns, a relation and a date:

```php
protected function configure(ResourceDefinition $definition): ResourceDefinition
{
    return $definition
        ->model(\App\Models\Post::class)
        ->title('title')
        ->searchable(['id', 'title']);
}

public function fields(LatheRequest $request): array
{
    return [
        Field::id()->sortable(),
        Field::text('Title')->sortable()->required(),
        Field::textarea('Excerpt')->hideFromIndex(),
        Field::belongsTo('Author'),
        Field::dateTime('Published at', 'published_at')->sortable()->nullable(),
    ];
}
```

See [Fields](fields.md) for every field type and [Relationships](relationships.md) for `Field::belongsTo()` and its siblings.

### Model

Every Resource needs a model. Lathe reads the table, the key and the timestamps from it.

```php
return $definition->model(\App\Models\Post::class);
```

A Resource without a model stops the boot with an error that names the class.

### Title and subtitle

The title is the text that stands for a record in search results, relation pickers and breadcrumbs. The subtitle is a second line. Pass a column name or a closure that receives the model:

```php
return $definition
    ->model(\App\Models\User::class)
    ->title(fn ($user) => $user->first_name.' '.$user->last_name)
    ->subtitle('email');
```

Without a title, Lathe uses the `id` column.

## Meta and additional information

`withMeta()` attaches values to a Resource instance, and `meta()` reads them. Call `withMeta()` in the constructor to set them for every request. Override the static `additionalInformation()` to compute values from the request. Lathe sends both with the Resource's part of every page, as `resource.meta` and `resource.extra`, so a custom page or a Resource plugin can read them:

```php
use Lathe\Http\Requests\LatheRequest;

public function __construct(?Model $model = null)
{
    parent::__construct($model);

    $this->withMeta(['tier' => 'gold']);
}

public static function additionalInformation(LatheRequest $request): array
{
    return ['viewer' => $request->user()?->email];
}
```

`additionalInformation()` returns `[]` by default. In a request handler, `$request->resourceInstance()` gives the Resource the route names, or `null`. `$request->newResource()` gives a new instance and answers 404 when there is none.

## Register Resources

Lathe finds every Resource in `app/Lathe/Resources` the first time the panel needs one. Your `app/Providers/LatheServiceProvider.php`, which `lathe:install` writes, does this in its `registerResources()` method. To register classes by hand instead, call `Lathe::registerResources()`:

```php
use App\Lathe\Resources\Post;
use App\Lathe\Resources\User;
use Lathe\Lathe;

protected function registerResources(): void
{
    Lathe::registerResources(User::class, Post::class);
}
```

To read another folder, call `Lathe::discoverResources()` with the directory and, if it cannot be guessed from `app_path()`, the namespace:

```php
Lathe::discoverResources(app_path('Admin/Resources'), 'App\\Admin\\Resources');
```

On a production server, run `php artisan lathe:cache` when you deploy. It stores the Resource list in one file, so a request does not scan the folder. See [Commands](../getting-started/commands.md).

Two Resources cannot share a URI key. Two Resources can share a model only when all but one call `->canonical(false)`. The canonical Resource is the one that relation fields and search results link to.

## The sidebar entry

Each Resource gets a sidebar entry from its class name. Change the entry with the definition or with attributes. Each setting below has both forms.

```php
use Lathe\Attributes\Resource\Group;
use Lathe\Attributes\Resource\Icon;
use Lathe\Attributes\Resource\NavigationLabel;

#[Group('Content')]
#[Icon('FileText')]
#[NavigationLabel('Blog posts')]
class Post extends Resource
{
    // ...
}
```

- `Group` puts Resources with the same name under one heading.
- `Icon` takes the name of a Lucide icon component, as a string.
- `NavigationLabel` replaces the label, which is the plural of the class name.
- `DisplayInNavigation(false)` hides the entry. The routes stay, so users can still open the Resource by its URL.

To replace the whole entry, override the static `menu()` method. It returns a `MenuItem`, or `null` to keep the default:

```php
use Lathe\Http\Requests\LatheRequest;
use Lathe\Menu\MenuItem;

public static function menu(LatheRequest $request): ?MenuItem
{
    return MenuItem::resource(static::class)->badge('New', 'info');
}
```

## The index table

### Style

The table style is `Default` or `Tight`. Vertical column borders are off by default.

```php
use Lathe\Attributes\Resource\ShowColumnBorders;
use Lathe\Attributes\Resource\TableStyle;
use Lathe\Enums\TableStyle as TableStyleEnum;

#[TableStyle(TableStyleEnum::Tight)]
#[ShowColumnBorders]
class Post extends Resource
{
    // ...
}
```

### Click action

A click on a cell moves the cursor there, and does not open the row. `clickAction` names what Enter does on a cell that cannot be edited, and what a click on the title cell does. By default both open the detail page. Change that with `ClickAction`, or `->clickAction()` in the definition. See [Workspace](../querying/workspace.md) for the keys:

```php
use Lathe\Enums\ClickAction;

return $definition
    ->model(\App\Models\Task::class)
    ->clickAction(ClickAction::Preview);
```

| Case | What Enter and a click on the title cell do |
|---|---|
| `Detail` | Opens the detail page. This is the default. |
| `Edit` | Opens the edit form. |
| `Select` | Ticks the row checkbox. |
| `Preview` | Opens the row in the preview panel beside the list. |
| `Ignore` | Does nothing. |

Space on any list cell opens the same [preview panel](../querying/preview-panel.md), whatever the click action. It shows the record's detail fields without its relation lists; override `fieldsForPreview()` to choose its fields instead. The same pattern works for `fieldsForIndex()`, `fieldsForDetail()`, `fieldsForCreate()`, `fieldsForUpdate()` and `fieldsForPeeking()`: each one takes a `LatheRequest` and returns a list of fields.

### Edit in a dialog or a sheet

By default Edit opens the edit form on its own page. `->editIn('modal')` opens it in a dialog over the page, and `->editIn('sheet')` in a sheet from the right. This holds for every Edit on the list (the row's pencil, the row menu, the preview panel and a click under `ClickAction::Edit`) and on the record page (the Edit button and the `e` key). The address does not change. A save closes the form and reloads the list or the record behind it. A Ctrl or Cmd click, a middle click and the edit URL itself still open the full edit page:

```php
return $definition
    ->model(\App\Models\Customer::class)
    ->editIn('modal');
```

The dialog's save button reads "Update" and the Resource's singular label.

### Pagination

`perPage()` sets the page size choices. The first value is the default, and each value is from 1 to the limit in `config/lathe.php` (100 by default).

```php
return $definition->model(\App\Models\Post::class)->perPage([25, 50, 100]);
```

Add `'all'` to let staff see every matching row on one page, with no pager:

```php
return $definition->model(\App\Models\Product::class)->perPage([25, 50, 100, 'all']);
```

The page-size select lists All once the list's count is known and is no more than the count cap (10,000 by default, set by `limits.count_cap` or `countStrategy()`). The URL then reads `per_page=all`. When more rows match than the cap, the server answers the first size instead, so it never reads more rows than the cap. `'all'` cannot be the first value, because the default page size must be a number. Lenses and relation panels keep whole-number sizes.

Ticking the header box on an All page selects every matching row, as **Select all** does, since a selection may name at most 1,000 rows by id (`limits.id_list_max`). A list with `selectAllMatching(false)` ticks its rows by id instead, so it may offer `'all'` only with a count cap no higher than that limit; Lathe refuses the Resource at boot otherwise.

`paginationType()` takes `PaginationType::Links` (page numbers), `Simple` (previous and next) or `LoadMore`. To set the page size of a relation panel, call `perPageOptions()` on the relation field. See [Relationships](relationships.md).

A list offers "Select all N" once the page is ticked. Call `selectAllMatching(false)` to remove it, and the `mod+shift+a` shortcut with it. The server then answers 422 to a bulk request that selects every matching row, so staff act on the rows they ticked.

### Default sort

With no sort in the URL, a list shows its newest records first, by primary key. `defaultSort()` names the column and direction a list opens in instead:

```php
return $definition->model(\App\Models\Order::class)->defaultSort('placed_at', 'desc');
```

A sort the user picks replaces it, and clearing that sort brings it back. A saved tab with its own sort keeps that sort. The primary key still breaks ties, in the default sort's direction. Lenses keep their own order.

### Counts with the rows

`withCount()` names relations the list counts in its rows query, so a cell or a tooltip can read `{relation}_count` without a query per row. Only the list's rows query selects them:

```php
return $definition->model(\App\Models\Order::class)->withCount(['items']);
```

### Row tones

`rowTone()` gives a record's row on the list a tone, so the rows that need a look stand out. The closure gets the row's model and returns `success`, `warning`, `danger`, `info` or `muted`, the names a badge uses, or `null` for none:

```php
return $definition->model(\App\Models\Order::class)->rowTone(fn (\App\Models\Order $order) => match (true) {
    $order->status === 'cancelled' => 'muted',
    $order->status === 'pending' && $order->placed_at->lt(now()->subDays(7)) => 'warning',
    default => null,
});
```

Every style draws each tone in light and dark: `muted` greys the row's text, and the others tint the row. A row keeps its tone when it is ticked, and an inline save that changes the record redraws it. Any other value throws a `LogicException` naming the Resource while `app.debug` is on; with it off, the row draws with no tone and a warning is logged.

### Search

`searchable()` names the columns the filter bar searches. A plain string matches the start of the value. Pass a `SearchableColumn` object for another strategy, such as `SearchableRelation` to search a related model's column:

```php
use Lathe\Search\SearchableRelation;

return $definition
    ->model(\App\Models\Order::class)
    ->searchable(['number', new SearchableRelation('customer', 'name')])
    ->globallySearchable();
```

`globallySearchable()` also puts the Resource in the panel's global search. `debounce()` sets how many seconds the box waits after the last key before it queries. The default is `0.5`.

To read the columns back, for example in a test, call `Resource::searchableColumns()`. It returns what the definition declared:

```php
$columns = Post::make()->searchableColumns();
// ['id', 'title']
```

### Polling

`polling()` reloads the index every given number of seconds. `showPollingToggle()` adds a switch so users can turn it off.

```php
return $definition->model(\App\Models\Order::class)->polling(10)->showPollingToggle();
```

### Choose columns

At the right end of the table header, the Columns picker lets each user show, hide, reorder and pin columns. A pinned column stays in view when the table scrolls sideways. The first column, the title, is always shown and always first. Lathe saves the choice per user, on the server, in the `lathe_user_preferences` table, so it follows the user to another browser.

A column you remove from code drops out of a saved choice. A column you add shows at the end. Reset to default in the picker deletes the saved choice.

Two routes keep the choice. `PUT api/resources/{resource}/columns` saves it, and `DELETE api/resources/{resource}/columns` answers 204 and removes it. The `PUT` body has three lists of field keys, and all three must be present:

```json
{"order": ["number", "customer", "total_cents"], "hidden": ["customer"], "pinned": ["number"]}
```

The route names no user, so each user writes only their own choice.

### Phone cards

Below 768 px, each index row is a card. A card shows a title, a badge, a value and one line of meta. Call `phoneCard()` to name the index column for each slot, by field key:

```php
return $definition
    ->model(\App\Models\Product::class)
    ->phoneCard(title: 'name', value: 'price_cents', meta: 'category');
```

A slot you leave out is picked from the index: the record's title, the first badge, the first number and the first relation. A key that is not an index column is ignored, and Lathe picks instead.

### Board

`->board('status')` on the definition shows the list as a Board too, one column of cards per option of that index select field. The [Board page](../querying/board.md) covers the columns, moving a card and the rules for the field.

Each column runs one query for its cards and one capped count, both with your filters, so index the board field together with the columns users sort by, for example `$table->index(['status', 'total_cents'])`.

### Soft deletes, saved tabs and borders

- Lathe detects the `SoftDeletes` trait on the model and adds a filter for trashed rows. Call `softDeletes(false)` to turn that off.
- `savedTabs()` lets users save their current filters and columns as named tabs.
- `borderless()` removes the dividers between fields on forms and detail pages.

## Eager loading

List the relations your fields read in `with()`, so Lathe loads them with the rows instead of one query per row:

```php
return $definition->model(\App\Models\Post::class)->with(['author', 'categories']);
```

## Default values for new records

`Resource::defaultAttributes()` returns the attributes a new model starts with, before any field fills it. A field's own default wins over it for the same key.

```php
use Lathe\Http\Requests\LatheRequest;

public static function defaultAttributes(LatheRequest $request): array
{
    return [
        'status' => 'draft',
        'author_id' => $request->user()?->getKey(),
    ];
}
```

Lathe shows these values in the create form and applies them when a record is stored.

## Replicate a record

Users can copy a record from its detail page. `replicateExcept()` lists the attributes the copy leaves empty. Lathe also leaves out every file column, so a copy never points at the original's files.

```php
public static function replicateExcept(): array
{
    return ['slug', 'published_at'];
}
```

## Lifecycle hooks

Override these static methods to run code around a write. Each receives the `LatheRequest` and the model:

- `beforeCreate()` and `afterCreate()`
- `beforeUpdate()` and `afterUpdate()`
- `beforeDelete()` and `afterDelete()`
- `beforeRestore()` and `afterRestore()`
- `beforeForceDelete()` and `afterForceDelete()`

```php
use Illuminate\Database\Eloquent\Model;

public static function afterCreate(LatheRequest $request, Model $model): void
{
    // Runs after the record is saved.
}
```

The `before` hooks run inside the write's database transaction. To add validation after the field rules pass, see [Validation](validation.md).

## Redirects

After a create or an update, the panel opens the record's detail page. After a delete, it opens the index. Override these static methods to send the user elsewhere:

```php
use Lathe\Resources\Resource;

public static function redirectAfterCreate(LatheRequest $request, Resource $resource): string
{
    return static::uriKey();
}
```

`redirectAfterUpdate()` takes the same arguments. `redirectAfterDelete()` takes only the request.

## Conflicts

When two users edit one record, the second save could overwrite the first. Lathe refuses a save if the record changed since the form loaded, and tells the user. This is on by default. Turn it off with `->trafficCop(false)` or the `TrafficCop` attribute.

## Query hooks

Each hook is a static method that receives the request and a query builder, and returns the builder. Use them to hide rows from users.

| Method | Narrows |
|---|---|
| `indexQuery()` | The index rows, counts and exports. |
| `detailQuery()` | The rows a detail page, delete or restore can reach. |
| `editQuery()` | The rows the edit form and update can reach. |
| `searchQuery()` | Global search. Defaults to `indexQuery()`. |
| `widgetQuery()` | The rows a widget reads. Defaults to `indexQuery()`. |
| `relatableQuery()` | The records a relation picker offers. |
| `replicateQuery()` | The records a copy can start from. |
| `scoutQuery()` | A Laravel Scout search. It receives the Scout builder. |

```php
use Illuminate\Database\Eloquent\Builder;

public static function indexQuery(LatheRequest $request, Builder $query): Builder
{
    return $query->where('published', true);
}
```

Because `searchQuery()` and `widgetQuery()` follow `indexQuery()`, a Resource that hides rows on the index hides them in search and in widgets too. Override either one to widen it.

## Authorization

Policies decide what each user may do with a Resource. A missing policy denies access. See [Policies](../security/policies.md).

## Attributes and the builder

Every setting on this page can be written as a PHP attribute or as a call on the definition. The definition starts from the class attributes, and your calls in `configure()` replace them for the same setting.

```php
use Lathe\Attributes\Resource\TableStyle;
use Lathe\Enums\TableStyle as TableStyleEnum;

#[TableStyle(TableStyleEnum::Tight)]
class Post extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition
            ->model(\App\Models\Post::class)
            ->title('title')
            ->searchable(['id', 'title']);
    }
}
```

Here the table style comes from the attribute and the rest from `configure()`. Pick one style for each Resource. Use `configure()` when you need a closure or a condition, because an attribute argument must be a constant. Attributes are not inherited from a parent Resource class.

These definition methods have no section above:

| Method | Effect |
|---|---|
| `parent(string $parent, string $relationship)` | Makes the Resource a child of a relation, and sets its breadcrumbs. |
| `canonical(bool)` | Whether relation fields and search link to this Resource for its model. |
| `canSee(Closure)` | Hides the Resource from requests the closure refuses. |
| `defaultGroup(string)` | The row grouping applied when the URL names none. |
| `globalSearchResults(int)` | The most rows this Resource adds to global search. |
| `globalSearchSubtitle(string\|Closure)` | The line under a result's title in global search, in place of the subtitle. |
| `scoutSearchResults(int)` | The most keys a Scout search reads. |
| `useScout(?bool)` | Forces Scout on or off. `null` detects it. |
| `maxPrimaryKeySize(int)` | The largest integer key the key search accepts. |
| `pickerResults(int)` | The page size of relation pickers. |

## What you see

After you run `php artisan lathe:resource Post`, add the fields and open `/lathe`. The sidebar has a Posts entry in the group and with the icon you set. It opens an index table with the columns from `fields()`, a filter bar that searches the columns you named, and a Create button. Enter on a cell and a click on the title cell do what you chose in `clickAction()`.
