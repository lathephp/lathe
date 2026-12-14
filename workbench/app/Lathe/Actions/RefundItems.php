<?php

namespace Workbench\App\Lathe\Actions;

use Illuminate\Support\Collection;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Lathe\Field\Field;
use Lathe\Field\FieldPatch;
use Lathe\Field\FormData;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Models\Order;
use Workbench\App\Models\OrderItem;
use Workbench\App\Models\Product;

/**
 * Refunds some lines of one order. Its form offers that order's own items, a note for each at
 * most, and amounts whose row fills its Amount with the price of the product picked in it.
 */
class RefundItems extends Action
{
    public function __construct()
    {
        parent::__construct();

        $this->withName('Refund items')->icon('undo-2')->sole();
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::multiSelect('Items')->options(fn (Order $record) => $record->items()->with('product')->orderBy('id')->get()
                ->mapWithKeys(fn (OrderItem $item) => [$item->id => "{$item->product?->name} ×{$item->quantity}"])->all())->required(),
            Field::repeater('Notes')->simple(Field::text('Note'))->max(fn (Order $record) => $record->items()->count()),
            Field::repeater('Amounts')->fields([
                Field::select('Product', 'product_id')->searchable()->options(fn () => Product::query()->orderBy('name')->pluck('name', 'id')->all()),
                Field::currency('Amount')->dependsOn('product_id', fn (FieldPatch $field, FormData $row) => ($product = Product::find($row->get('product_id'))) instanceof Product
                    ? $field->setValue(number_format($product->price_cents / 100, 2, '.', ''))
                    : null),
            ])->max(fn (Order $record) => $record->items()->count()),
        ];
    }

    public function handle(ActionFields $fields, Collection $models): ActionResult
    {
        $order = $models->firstOrFail();
        assert($order instanceof Order);
        $items = $fields->get('items');

        return ActionResult::message("{$order->number}: ".count(is_array($items) ? $items : []).' items refunded.');
    }
}
