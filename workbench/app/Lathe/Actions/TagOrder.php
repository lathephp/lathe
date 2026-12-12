<?php

namespace Workbench\App\Lathe\Actions;

use Illuminate\Support\Collection;
use Lathe\Actions\Action;
use Lathe\Actions\ActionFields;
use Lathe\Actions\ActionResult;
use Lathe\Field\Field;
use Lathe\Field\TagsField;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Models\Order;

/**
 * Names the typed tags in its toast. Orders have no tags column, so it stores nothing.
 */
class TagOrder extends Action
{
    public function __construct()
    {
        parent::__construct();

        $this->withName('Tag order')->icon('tag')->sole()->pinned()->tone('info');
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::tags('Tags', 'tags')];
    }

    public function handle(ActionFields $fields, Collection $models): ActionResult
    {
        $order = $models->whereInstanceOf(Order::class)->firstOrFail();
        // An action's fields arrive as the form sent them, so the tags are cleaned here.
        $tags = TagsField::clean($fields->get('tags'));

        return Action::message("{$order->number} tagged: ".implode(', ', $tags));
    }
}
