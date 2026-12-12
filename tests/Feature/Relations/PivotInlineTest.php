<?php

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Lathe\Events\ResourceAttachmentUpdated;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/** Products whose Tags carry a required Note beside the Position, in a column only these tests add. */
class PivotInlineNoteProducts extends Resource
{
    public static function uriKey(): string
    {
        return 'pivot-inline-note-products';
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(Product::class)->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::morphToMany('Tags')->pivotFields([
                Field::number('Position')->min(0)->max(1000)->required()->inline(),
                Field::text('Note')->required(),
            ]),
        ];
    }
}

function pivotRow(int $tag): object
{
    $row = DB::table('taggables')->where('taggable_type', Product::class)->where('taggable_id', 1)->where('tag_id', $tag)->first();

    expect($row)->not->toBeNull();

    return $row;
}

function withNotes(): void
{
    Schema::table('taggables', fn (Blueprint $table) => $table->string('note')->nullable());
    DB::table('taggables')->where('taggable_type', Product::class)->where('taggable_id', 1)->update(['note' => 'keep']);
    Lathe::registerResources(PivotInlineNoteProducts::class);
}

it('marks the Tags panel\'s Position column as a pivot column that edits inline', function () {
    $columns = collect($this->getJson('/lathe/api/resources/products/1/tags')->assertOk()->json('columns'))->keyBy('key');

    expect($columns['position'])->toMatchArray(['inline' => true, 'pivot' => true])
        ->and($columns['name'])->not->toHaveKey('pivot');
});

it('saves a Position sent alone through the pivot route and fires the pivot-updated event', function () {
    Event::fake([ResourceAttachmentUpdated::class]);

    $this->putJson('/lathe/api/resources/products/1/tags/4/pivot', ['pivot' => ['position' => 7]])
        ->assertOk()
        ->assertExactJson(['updated' => true]);

    expect(pivotRow(4)->position)->toBe(7);
    Event::assertDispatched(ResourceAttachmentUpdated::class, fn (ResourceAttachmentUpdated $event) => $event->relationship === 'tags'
        && $event->ids === [4] && $event->original === ['position' => 0] && $event->changes === ['position' => 7]);
});

it('keeps another required pivot field\'s value when the body sends only the Position', function () {
    withNotes();

    $this->putJson('/lathe/api/resources/pivot-inline-note-products/1/tags/4/pivot', ['pivot' => ['position' => 7]])->assertOk();

    expect(pivotRow(4))->position->toBe(7)->note->toBe('keep');
});

it('still refuses a dialog body that sends the other required pivot field blank', function () {
    withNotes();

    $this->putJson('/lathe/api/resources/pivot-inline-note-products/1/tags/4/pivot', ['pivot' => ['position' => 7, 'note' => null]])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['pivot.note']);

    expect(pivotRow(4))->position->toBe(0)->note->toBe('keep');
});

it('answers a Position over its max with the max message and keeps the stored one', function () {
    $this->putJson('/lathe/api/resources/products/1/tags/4/pivot', ['pivot' => ['position' => 5000]])
        ->assertUnprocessable()
        ->assertJsonPath('errors', ['pivot.position' => ['The Position field must not be greater than 1000.']]);

    expect(pivotRow(4)->position)->toBe(0);
});

it('refuses the save to a user the product policy refuses attachTags', function () {
    $this->actingAs(User::where('email', 'editor@lathephp.com')->firstOrFail());

    expect($this->getJson('/lathe/api/resources/products/relate-authorization?resourceId=1')->assertOk()->json('tags.attach'))->toBeFalse();

    $this->putJson('/lathe/api/resources/products/1/tags/4/pivot', ['pivot' => ['position' => 7]])->assertForbidden();

    expect(pivotRow(4)->position)->toBe(0);
});
