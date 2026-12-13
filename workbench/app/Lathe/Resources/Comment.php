<?php

namespace Workbench\App\Lathe\Resources;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Notification;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Notifications\LatheNotification;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Resources\ResourceRegistry;
use Workbench\App\Models\Comment as CommentModel;
use Workbench\App\Models\User;

class Comment extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(CommentModel::class)
            ->group('Content')
            ->title('body')
            ->searchable(['body'])
            ->icon('MessageSquare');
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::morphTo('Commentable')->types([Post::class, Product::class]),
            Field::textarea('Body')->required()->showOnIndex(),
        ];
    }

    /**
     * A new comment rings the bell of everyone else who commented on the same record; the
     * thread itself sends nothing.
     */
    public static function afterCreate(LatheRequest $request, Model $model): void
    {
        if (! $model instanceof CommentModel || $model->user === null || $model->commentable === null) {
            return;
        }

        $others = User::query()->whereIn('id', CommentModel::query()
            ->where('commentable_type', $model->commentable_type)
            ->where('commentable_id', $model->commentable_id)
            ->whereNotNull('user_id')
            ->where('user_id', '!=', $model->user_id)
            ->select('user_id'))->get();
        $resource = app(ResourceRegistry::class)->forModel($model->commentable::class);
        $key = $model->commentable->getKey();
        $key = is_int($key) || is_string($key) ? (string) $key : '';
        $title = $resource === null ? $key : $resource::make($model->commentable)->title();

        $notification = (new LatheNotification)->info()->icon('MessageSquare')
            ->message("{$model->user->name} commented on {$title}")
            ->body($model->body);

        if ($resource !== null) {
            $notification->action('View', '/'.trim(Lathe::path(), '/')."/resources/{$resource::uriKey()}/{$key}");
        }

        Notification::send($others, $notification);
    }
}
