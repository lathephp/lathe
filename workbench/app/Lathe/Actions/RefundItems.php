<?php

namespace Workbench\App\Lathe\Actions;

use Illuminate\Support\Collection;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Models\Order;
use Workbench\App\Models\OrderItem;

/**
 * Refunds some lines of one order. Its form offers that order's own items, and a note for each
 * at most.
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
