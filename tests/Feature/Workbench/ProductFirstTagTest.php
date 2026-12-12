<?php

use Illuminate\Support\Facades\Gate;
use Lathe\Testing\LatheTest;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

function firstTag(): mixed
{
    return collect(LatheTest::resource('products')->show(1)->assertOk()->json('props.record.fields'))->firstWhere('key', 'first_tag')['value'] ?? null;
}

it('reads the tag with the lowest Position as First tag, after a pivot save, a detach and an attach', function () {
    $seeded = firstTag();

    $this->putJson('/lathe/api/resources/products/1/tags/4/pivot', ['pivot' => ['position' => 5]])->assertOk();
    $moved = firstTag();

    $this->deleteJson('/lathe/api/resources/products/1/tags/5')->assertOk();
    $detached = firstTag();

    $this->postJson('/lathe/api/resources/products/1/tags', ['related_id' => 1, 'pivot' => ['position' => 2]])->assertSuccessful();
    $attached = firstTag();

    expect([$seeded, $moved, $detached, $attached])->toBe(['tag-4', 'tag-5', 'tag-4', 'sale']);
});

it('asks the Tags panel to reload the record after a save there', function () {
    $tags = collect(LatheTest::resource('products')->show(1)->assertOk()->json('props.record.layout'))
        ->flatMap(fn (array $block) => [$block, ...($block['tabs'] ?? []), ...($block['blocks'] ?? [])])
        ->firstWhere('key', 'tags');

    expect($tags['field']['refreshesRecord'] ?? null)->toBeTrue();
});
