<?php

namespace Workbench\App\Lathe\Actions;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Workbench\App\Models\Order;

/**
 * Sends a shipped order out again. Only a shipped order offers it; ticked with others, it runs on
 * the shipped ones alone.
 */
class Reship extends Action
{
    public function __construct()
    {
        parent::__construct();

        $this->icon('truck')->showInline()->canRunWhen(fn (Model $order) => $order->getAttribute('status') === 'shipped')->hideWhenRefused()->tone('warning');
    }

    public function handle(ActionFields $fields, Collection $models): ActionResult
    {
        $order = $models->firstOrFail();
        assert($order instanceof Order);

        return ActionResult::message($order->number.' reshipped.');
    }

    public function handleResult(ActionFields $fields, array $results): ActionResult
    {
        return count($results) === 1 ? parent::handleResult($fields, $results) : ActionResult::message(count($results).' orders reshipped.');
    }
}
