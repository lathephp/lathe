<?php

namespace Workbench\App\Lathe\Actions;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Date;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Lathe\Actions\Step;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Support\Timezone;
use Workbench\App\Models\Order;

/**
 * Ships orders with a carrier and a tracking number, in two steps.
 */
class ShipWithTracking extends Action
{
    public function __construct()
    {
        parent::__construct();

        $this->withName('Ship with tracking')->group('Fulfilment')->icon('package-check')->showInline()->formDefaults(fn (Order $order, LatheRequest $request) => [
            'carrier' => $order->customer->country === 'US' ? 'UPS' : 'DHL',
            'shipped_on' => app(Timezone::class)->localDay(Date::now(), app(Timezone::class)->forRequest($request)),
        ]);
    }

    public function steps(LatheRequest $request): array
    {
        return [
            Step::make('Carrier')->fields([
                Field::select('Carrier')->options(['UPS' => 'UPS', 'DHL' => 'DHL', 'FedEx' => 'FedEx'])->required(),
                Field::text('Tracking number')->required()->validationAttribute('tracking number'),
            ]),
            Step::make('Dates')->fields([
                Field::date('Shipped on')->required(),
                Field::date('Delivery by')->nullable()->dependsOn('shipped_on')->min(fn (array $values) => $values['shipped_on'] ?? null),
            ]),
        ];
    }

    public function handle(ActionFields $fields, Collection $models): ActionResult
    {
        $orders = $models->whereInstanceOf(Order::class);

        foreach ($orders as $order) {
            $order->forceFill(['status' => 'shipped'])->save();
        }

        $shipped = $orders->count() === 1 ? $orders->firstOrFail()->number : "{$orders->count()} orders";

        return ActionResult::message("Shipped {$shipped} with {$fields->string('carrier')} {$fields->string('tracking_number')}");
    }
}
