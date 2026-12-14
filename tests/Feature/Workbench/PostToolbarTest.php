<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Lathe\Testing\LatheTest;
use Workbench\App\Models\Post;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    $this->admin = User::where('email', 'admin@lathephp.com')->firstOrFail();
    LatheTest::actingAs($this->admin);
});

it('asks for six buttons on the Posts Body field', function () {
    $post = Post::query()->firstOrFail();
    $fields = collect(LatheTest::resource('posts')->updateFields($post->id)->assertOk()->json('fields'))->keyBy('key');

    expect($fields['body']['toolbar'])->toBe(['bold', 'italic', 'strike', 'link', 'orderedList', 'blockquote']);
});

it('stores and shows a link, strike, numbered list and quote', function () {
    $post = Post::query()->firstOrFail();
    $html = '<p><a href="https://example.test">word</a> <s>x</s></p><ol><li>one</li></ol><blockquote><p>q</p></blockquote>';

    LatheTest::resource('posts')->update($post->id, ['title' => $post->title, 'status' => $post->status, 'body' => $html])->assertOk();

    $stored = (string) DB::table('posts')->where('id', $post->id)->value('body');
    $body = collect(LatheTest::resource('posts')->show($post->id)->assertOk()->json('props.record.fields'))->firstWhere('key', 'body');
    $shown = $body['value']['__html'];

    foreach (['<a href="https://example.test"', '<s>', '<ol>', '<blockquote>'] as $tag) {
        expect($shown)->toContain($tag);
    }
    expect($stored)->toContain('<a href="https://example.test"')->toContain('<s>')->toContain('<ol>')->toContain('<blockquote>');
});

it('keeps a javascript link out of the column', function () {
    $post = Post::query()->firstOrFail();

    LatheTest::resource('posts')->update($post->id, ['title' => $post->title, 'status' => $post->status, 'body' => '<p><a href="javascript:alert(1)">x</a></p>'])->assertOk();

    expect((string) DB::table('posts')->where('id', $post->id)->value('body'))->not->toContain('javascript:');
});
