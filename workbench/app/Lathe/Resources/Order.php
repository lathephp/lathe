<?php

namespace Workbench\App\Lathe\Resources;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Lathe\Actions\Export\ExportAction;
use Lathe\Enums\CardWidth;
use Lathe\Enums\Icon;
use Lathe\Field\CurrencyField;
use Lathe\Field\Field;
use Lathe\Field\FieldPatch;
use Lathe\Field\FormData;
use Lathe\Field\SelectField;
use Lathe\Groups\Group;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Layout\Section;
use Lathe\Menu\Badge;
use Lathe\Menu\MenuItem;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Search\SearchableRelation;
use Lathe\Summaries\Summary;
use Lathe\Support\Timezone;
use Lathe\Tabs\Tab;
use Workbench\App\Lathe\Actions\CancelOrder;
use Workbench\App\Lathe\Actions\HoldOrder;
use Workbench\App\Lathe\Actions\MarkPaid;
use Workbench\App\Lathe\Actions\MarkShipped;
use Workbench\App\Lathe\Actions\Refund;
use Workbench\App\Lathe\Actions\RefundItems;
use Workbench\App\Lathe\Actions\Reship;
use Workbench\App\Lathe\Actions\ShipWithTracking;
use Workbench\App\Lathe\Actions\TagOrder;
use Workbench\App\Lathe\Filters\CustomerProfile;
use Workbench\App\Lathe\Filters\OrderCustomer;
use Workbench\App\Lathe\Filters\OrderPlaced;
use Workbench\App\Lathe\Filters\OrderStatus;
use Workbench\App\Lathe\Lenses\CustomerTotals;
use Workbench\App\Lathe\Lenses\PendingOrders;
use Workbench\App\Lathe\ResourcePlugins\ActivityTimeline;
use Workbench\App\Lathe\Widgets\Cancellations;
use Workbench\App\Lathe\Widgets\OrderLines;
use Workbench\App\Lathe\Widgets\Revenue;
use Workbench\App\Models\Order as OrderModel;
use Workbench\App\Models\Product as ProductModel;
use Workbench\App\Models\User;

class Order extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(OrderModel::class)
            ->group('Store')
            ->title('number')
            ->globalSearchSubtitle(function (Model $order) {
                assert($order instanceof OrderModel);

                return implode(' · ', [$order->customer->name, $order->placed_at->format('M j, Y'), $this->total()->formatMoney($order->total_cents / 100)]);
            })
            // Contains, so "warren" finds the orders of "Prof. Warren Shields II".
            ->searchable(['number', new SearchableRelation('customer', 'name', 'contains')])
            ->globallySearchable()
            ->globalSearchResults(3)
            ->with(['customer'])
            // Counted in the rows query, for the Total cell's tooltip.
            ->withCount(['items'])
            ->icon('ShoppingCart')
            ->recordHeader(meta: 'placed_at')
            ->board('status')
            ->savedTabs()
            ->editIn('sheet')
            ->defaultSort('placed_at', 'desc')
            // A cancelled order is done with; a pending one a week old needs chasing.
            ->rowTone(fn (OrderModel $order) => match (true) {
                $order->status === 'cancelled' => 'muted',
                $order->status === 'pending' && $order->placed_at->lt(now()->subDays(7)) => 'warning',
                default => null,
            })
            ->polling(10)
            ->showPollingToggle();
    }

    /** An order's statuses, by value, with their labels. */
    private const array STATUSES = ['pending' => 'Pending', 'paid' => 'Paid', 'shipped' => 'Shipped', 'cancelled' => 'Cancelled'];

    public function fields(LatheRequest $request): array
    {
        return [
            // The form's two cards: the order, with its customer first and full width, then its items.
            Section::make('Order', [
                // The Customer type is not an order column: it only narrows the picker, and a save leaves it out.
                Field::belongsTo('Customer')->searchable()->creatable()->dependsOn('customer_type')
                    ->relatableQuery(fn (LatheRequest $request, Builder $query, FormData $form) => $form->has('customer_type') ? $query->where($query->qualifyColumn('type'), $form->get('customer_type')) : $query),
                Field::select('Customer type', 'customer_type')->options(['person' => 'Person', 'company' => 'Company'])->onlyOnForms()
                    ->fillUsing(fn () => null)
                    ->resolveUsing(fn (Model $order) => $order instanceof OrderModel && $order->exists ? $order->customer->type : null),
                $this->status()->required()->default('pending')->showOnPreview(),
                Field::dateTime('Placed', 'placed_at')->sortable()->required()->showOnPreview(),
                Field::text('Number')->required()->sortable()->showOnPreview(),
                Field::dateTime('Created', 'created_at')->onlyOnDetail()->canSee(fn (LatheRequest $request) => $request->user() instanceof User && $request->user()->email === 'admin@lathephp.com'),
            ]),
            // Detail lists the items in the Items tab; the form edits them in the repeater below.
            Field::hasMany('Items')->withCount()->collapsible(),
            Section::make('Items', [
                Field::repeater('Items')->asHasMany('items')->onlyOnForms()->fields([
                    // 500 products: the select lists them by name and searches them in the browser.
                    Field::select('Product', 'product_id')->required()->searchable()
                        ->options(fn () => ProductModel::query()->orderBy('name')->pluck('name', 'id')->all()),
                    Field::number('Quantity')->min(1)->required(),
                    // Picking a product sets the row's Price to the product's, as the form shows it: 2499 is 24.99.
                    Field::currency('Price', 'price_cents')->asMinorUnits()->required()
                        ->dependsOn('product_id', fn (FieldPatch $field, FormData $row) => ($product = ProductModel::find($row->get('product_id'))) instanceof ProductModel
                            ? $field->setValue(number_format($product->price_cents / 100, 2, '.', ''))
                            : null),
                ])->addable(false)->confirmRemoval()->grid(2)->rowLabel('quantity', 'Item #{{index}}'),
                $this->total()->required()->showOnPreview()
                    // The page counts the items with the Items panel's withCount().
                    ->detailLabel(fn (OrderModel $order) => trans_choice('Total (:count item)|Total (:count items)', $count = (int) $order->items_count, ['count' => $count])),
            ]),
            // Only a cancelled order's page shows when and why; the form keeps both fields.
            Section::make('Cancellation', [
                Field::dateTime('Cancelled at', 'cancelled_at')->nullable(),
                Field::text('Reason', 'cancellation_reason')->nullable(),
            ])->hideFromDetail(fn (OrderModel $order) => $order->status !== 'cancelled'),
            ActivityTimeline::make()->heading('Activity timeline'),
        ];
    }

    /**
     * The index keeps its m2 columns in their order; the record pages group them.
     */
    public function fieldsForIndex(LatheRequest $request): array
    {
        return [
            Field::text('Number')->sortable(),
            Field::belongsTo('Customer')->sortable(),
            // Saves to the order's customer, under the customer's policy and rules.
            Field::text('Customer email', 'customer.email')->rules('email', 'max:255', 'unique:customers,email,{{resourceId}}')->limit(24)->inline()->refreshesTable(),
            $this->status(),
            // An order of $1,000.00 or more stands out in the list.
            $this->total()->cellTone(fn (OrderModel $order) => $order->total_cents >= 100000 ? 'success' : null)->bold(fn (OrderModel $order) => $order->total_cents >= 100000)->summarize(Summary::sum()->label('Revenue')->format(fn (int|float|string $cents) => (string) $this->total()->formatMoney((float) $cents / 100)))
                // The list counts the items in its rows query (withCount() above); a saved row counts its own.
                ->tooltip(fn (OrderModel $order) => trans_choice(':count item|:count items', $count = (int) ($order->items_count ?? $order->items()->count()), ['count' => $count])),
            // Grouped by Placed, the group header names the day, so each row shows only its time.
            Field::dateTime('Placed', 'placed_at')->sortable()->required()->inline()->displayUsing(
                // The group control writes the direction too, as in placed:desc.
                fn (mixed $value, ?LatheRequest $request) => is_string($value) && $value !== '' && $request !== null && explode(':', $request->string('group')->toString())[0] === 'placed'
                    ? Carbon::parse($value)->setTimezone(app(Timezone::class)->forRequest($request))->format('H:i')
                    : $value,
            ),
            Field::dateTime('Created', 'created_at')->sortable()->hiddenByDefault(),
        ];
    }

    /**
     * The sidebar entry counts the orders that wait, cached per user for a minute.
     */
    public static function menu(LatheRequest $request): ?MenuItem
    {
        return MenuItem::resource('orders')->icon(Icon::ShoppingCart)
            ->withBadge(fn () => number_format(OrderModel::query()->where('status', 'pending')->count()), 60, Badge::WARNING);
    }

    public static function replicateExcept(): array
    {
        return ['number'];
    }

    protected function status(): SelectField
    {
        return Field::select('Status')
            // An order moves forward: pending to paid or cancelled, paid to shipped or cancelled.
            // A new order, which has no status yet, may start at any of them.
            ->options(fn (OrderModel $record) => array_intersect_key(self::STATUSES, array_flip(match ($record->status) {
                'pending' => ['pending', 'paid', 'cancelled'],
                'paid' => ['paid', 'shipped', 'cancelled'],
                'shipped', 'cancelled' => [$record->status],
                default => array_keys(self::STATUSES),
            })))
            ->badges(['pending' => 'warning', 'paid' => 'info', 'shipped' => 'success', 'cancelled' => 'neutral'])
            ->meter(except: ['cancelled'])
            ->inline()
            ->refreshesTable()
            ->inlineToast(fn (OrderModel $record) => "{$record->number} is now ".(self::STATUSES[$record->status] ?? $record->status));
    }

    protected function total(): CurrencyField
    {
        return Field::currency('Total', 'total_cents')->asMinorUnits()->sortable()->filterable(scale: 100);
    }

    public function filters(LatheRequest $request): array
    {
        return [(new OrderStatus)->multiple(), new OrderCustomer, new OrderPlaced, new CustomerProfile];
    }

    /**
     * Revenue and cancellations above the list, as thirds with their own range selects as in
     * lathe-demo, and the order's own lines on its page.
     */
    public function widgets(LatheRequest $request): array
    {
        return [Revenue::make()->width(CardWidth::Third), Cancellations::make()->width(CardWidth::Third), new OrderLines];
    }

    public function lenses(LatheRequest $request): array
    {
        return [new PendingOrders, new CustomerTotals];
    }

    public function actions(LatheRequest $request): array
    {
        return [
            ExportAction::make()->completedMessage(fn (int $exported, int $failed) => 'Exported '.number_format($exported).' orders. '.number_format($failed).' failed.'),
            new Refund,
            new MarkPaid,
            new MarkShipped,
            new ShipWithTracking,
            new CancelOrder,
            new HoldOrder,
            new Reship,
            new RefundItems,
            new TagOrder,
        ];
    }

    public function groups(LatheRequest $request): array
    {
        return [
            // In the order an order moves through, not A to Z.
            Group::make('status')->titlePrefixedWithLabel()->collapsible()->orderUsing(
                fn (Builder $query, string $direction) => $query->orderByRaw("case orders.status when 'pending' then 1 when 'paid' then 2 when 'shipped' then 3 else 4 end ".($direction === 'desc' ? 'desc' : 'asc')),
            ),
            Group::make('placed_at', 'placed')->date(),
        ];
    }

    public function tabs(LatheRequest $request): array
    {
        return [
            Tab::make('All')->withCount(),
            Tab::make('Pending')
                ->modifyQueryUsing(fn (Builder $query) => $query->where($query->qualifyColumn('status'), 'pending'))
                ->withCount()
                ->badgeType('warning'),
            Tab::make('Paid')
                ->modifyQueryUsing(fn (Builder $query) => $query->where($query->qualifyColumn('status'), 'paid'))
                ->withCount(),
        ];
    }
}
