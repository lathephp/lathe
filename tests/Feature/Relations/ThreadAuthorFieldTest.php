<?php

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Resources\ResourceRegistry;
use Workbench\App\Models\Comment;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

/** Comments whose Resource lists their author, as a required belongsTo. */
class AuthoredComments extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Comment::class)->title('body')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::morphTo('Commentable')->types([ThreadedProducts::class]),
            Field::belongsTo('User'),
            Field::textarea('Body')->required(),
        ];
    }
}

class ThreadedProducts extends Resource
{
    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Product::class)->title('name')->canonical(false);
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::text('Name'), Field::morphMany('Comments')->resource(AuthoredComments::class)->asThread(author: 'user')];
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    app(ResourceRegistry::class)->register(AuthoredComments::class, ThreadedProducts::class);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

it('stores the signed-in user as the author when the related Resource requires an author field', function (array $sent) {
    $editor = User::where('email', 'editor@lathephp.com')->value('id');
    $body = ['body' => 'Restock due Friday', ...array_map(fn ($value) => $value === 'editor' ? ['value' => $editor] : $value, $sent)];
    $uriKey = (new AuthoredComments)->uriKey();
    $parent = (new ThreadedProducts)->uriKey();

    $id = $this->postJson("/lathe/api/resources/{$uriKey}?via={$parent}/1/comments", $body)->assertCreated()->json('id');

    expect(Comment::findOrFail($id)->user?->email)->toBe('admin@lathephp.com');
})->with([
    'no author sent' => [[]],
    'another author sent' => [['user' => 'editor']],
]);
