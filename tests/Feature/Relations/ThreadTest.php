<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Field\FieldContext;
use Lathe\Http\Requests\LatheRequest;
use Workbench\App\Models\Comment;
use Workbench\App\Models\Post;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/** A product with no comments, given $count comments a minute apart, the newest a minute ago. */
function threadOf(int $count): Product
{
    $product = Product::whereNotIn('id', Comment::where('commentable_type', Product::class)->pluck('commentable_id'))->orderBy('id')->firstOrFail();
    $admin = User::where('email', 'admin@lathephp.com')->value('id');

    DB::table('comments')->insert(array_map(fn (int $i) => [
        'commentable_type' => Product::class,
        'commentable_id' => $product->id,
        'user_id' => $admin,
        'body' => "Comment {$i}",
        'created_at' => now()->subMinutes($count - $i + 1),
        'updated_at' => now()->subMinutes($count - $i + 1),
    ], range(1, $count)));

    return $product;
}

it('marks Products\' Comments as a thread by its user, and leaves Posts\' a panel', function () {
    $product = collect($this->getJson('/lathe/api/resources/products/1/comments')->assertOk()->json('entries'));
    $field = collect((new Workbench\App\Lathe\Resources\Product)->fieldsFor(FieldContext::Detail, LatheRequest::createFrom(request()))->all())
        ->first(fn ($field) => $field->attribute() === 'comments');
    $post = Comment::where('commentable_type', Post::class)->value('commentable_id');

    expect($field->jsonSerialize()['thread'])->toBe(['author' => 'user'])
        ->and($product)->toHaveCount(3)
        ->and($this->getJson("/lathe/api/resources/posts/{$post}/comments")->assertOk()->json())->toHaveKey('rows')->not->toHaveKey('entries');
});

it("reads product 1's comments oldest first, each with its author, its time and its body", function () {
    $entries = $this->getJson('/lathe/api/resources/products/1/comments')->assertOk()->json('entries');

    expect(array_map(fn (array $entry) => $entry['author']['name'], $entries))->toBe(['Admin User', 'Editor User', 'Admin User'])
        ->and(array_map(fn (array $entry) => $entry['createdAtHuman'], $entries))->toBe(['3 hours ago', '2 hours ago', '1 hour ago'])
        ->and($entries[0]['author']['avatar']['initials'])->toBe('AU')
        ->and($entries[0]['createdAt'])->toBe(Comment::find($entries[0]['id'])->created_at->toIso8601String())
        // The body is the related Resource's own fields, without the field that points back at the product.
        ->and(array_column($entries[0]['fields'], 'key'))->toBe(['body'])
        ->and($entries[0]['fields'][0]['value'])->toBe('Supplier confirmed the next batch ships this week.');
});

it('reads the newest 50 of a long thread, then the earlier ones before the oldest it showed', function () {
    $product = threadOf(60);

    // The server sets the page: a forged size or sort reads the same 50.
    $page = $this->getJson("/lathe/api/resources/products/{$product->id}/comments?per_page=100&sort=-body")->assertOk()->json();
    $earlier = $this->getJson("/lathe/api/resources/products/{$product->id}/comments?before={$page['entries'][0]['id']}")->assertOk()->json();

    expect(array_map(fn (array $entry) => $entry['fields'][0]['value'], $page['entries']))->toBe(array_map(fn (int $i) => "Comment {$i}", range(11, 60)))
        ->and($page['hasEarlier'])->toBeTrue()
        ->and(array_map(fn (array $entry) => $entry['fields'][0]['value'], $earlier['entries']))->toBe(array_map(fn (int $i) => "Comment {$i}", range(1, 10)))
        ->and($earlier['hasEarlier'])->toBeFalse();
});

it('orders comments made in the same second by their key', function () {
    $product = threadOf(2);
    Comment::where('commentable_id', $product->id)->where('commentable_type', Product::class)->update(['created_at' => now()->subMinute()]);

    expect(array_map(fn (array $entry) => $entry['fields'][0]['value'], $this->getJson("/lathe/api/resources/products/{$product->id}/comments")->json('entries')))
        ->toBe(['Comment 1', 'Comment 2']);
});

it('reads an empty thread, and refuses an earlier page before a comment of another thread', function () {
    $product = threadOf(1);
    Comment::where('commentable_id', $product->id)->where('commentable_type', Product::class)->delete();
    $other = Comment::where('commentable_type', Product::class)->where('commentable_id', 1)->value('id');

    expect($this->getJson("/lathe/api/resources/products/{$product->id}/comments")->assertOk()->json())->toBe(['entries' => [], 'hasEarlier' => false]);
    $this->getJson("/lathe/api/resources/products/{$product->id}/comments?before={$other}")->assertNotFound();
    $this->getJson("/lathe/api/resources/products/{$product->id}/comments?before=abc")->assertNotFound();
});

it('keeps a body with a script tag as text the page escapes', function () {
    $comment = Comment::where('commentable_type', Product::class)->where('commentable_id', 1)->orderBy('id')->firstOrFail();
    $comment->update(['body' => '<script>alert(1)</script>']);

    $entry = $this->getJson('/lathe/api/resources/products/1/comments')->json('entries.0');

    expect($entry['fields'][0]['component'])->toBe('textarea-field')
        ->and($entry['fields'][0]['value'])->toBe('<script>alert(1)</script>');
});

function actAs(string $email): User
{
    $user = User::where('email', $email)->firstOrFail();
    test()->actingAs($user);

    return $user;
}

it("stores a comment written in the thread as the signed-in user's, whatever author the request names", function () {
    $admin = actAs('admin@lathephp.com');
    $editor = User::where('email', 'editor@lathephp.com')->firstOrFail();

    $id = $this->postJson('/lathe/api/resources/comments?via=products/1/comments', ['body' => 'Restock due Friday', 'user_id' => $editor->id, 'user' => ['value' => $editor->id]])
        ->assertCreated()->json('id');
    $entries = $this->getJson('/lathe/api/resources/products/1/comments')->json('entries');

    expect(Comment::findOrFail($id)->user_id)->toBe($admin->id)
        ->and(end($entries)['author']['name'])->toBe('Admin User')
        ->and(end($entries)['fields'][0]['value'])->toBe('Restock due Friday')
        // A comment written this second reads as just now, not "0 seconds ago".
        ->and(end($entries)['createdAtHuman'])->toBe('just now');
});

it('refuses a comment with an empty body', function () {
    $this->postJson('/lathe/api/resources/comments?via=products/1/comments', ['body' => ''])->assertUnprocessable()->assertJsonValidationErrors('body');
});

it("offers Delete on the user's own comments only, and refuses a delete of another's", function () {
    actAs('editor@lathephp.com');
    $entries = collect($this->getJson('/lathe/api/resources/products/1/comments')->json('entries'));
    $own = $entries->firstWhere('author.name', 'Editor User');
    $admins = $entries->firstWhere('author.name', 'Admin User');

    expect($entries->map(fn (array $entry) => [$entry['author']['name'], $entry['abilities']['delete']])->all())
        ->toBe([['Admin User', false], ['Editor User', true], ['Admin User', false]]);

    $this->deleteJson("/lathe/api/resources/comments/{$admins['id']}")->assertForbidden();
    $this->deleteJson("/lathe/api/resources/comments/{$own['id']}")->assertOk();

    expect(Comment::find($admins['id']))->not->toBeNull()
        ->and(Comment::find($own['id']))->toBeNull();
});

it("tells the product's other commenters about a new comment, once each, and not its author", function () {
    $admin = actAs('admin@lathephp.com');
    $editor = User::where('email', 'editor@lathephp.com')->firstOrFail();

    $this->postJson('/lathe/api/resources/comments?via=products/1/comments', ['body' => 'Restock due Friday'])->assertCreated();

    $notes = $editor->notifications()->get();

    expect($notes)->toHaveCount(1)
        ->and($notes->first()->data['message'])->toBe('Admin User commented on '.Product::findOrFail(1)->name)
        ->and($notes->first()->data['body'])->toBe('Restock due Friday')
        ->and($admin->notifications()->count())->toBe(0);
});

it('leaves a comment created under a panel that is no thread without an author', function () {
    $post = Comment::where('commentable_type', Post::class)->value('commentable_id');

    $id = $this->postJson("/lathe/api/resources/comments?via=posts/{$post}/comments", ['body' => 'On a post'])->assertCreated()->json('id');

    expect(Comment::findOrFail($id)->user_id)->toBeNull();
});
