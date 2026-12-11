<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Support\Facades\Gate;
use Lathe\Field\Field;
use Lathe\Http\Middleware\HandleInertiaRequests;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

/**
 * The props the client's reload after a refreshesTable save asks for, in one request.
 *
 * @return array<string, mixed>
 */
function reloadAfterSave(string $query): array
{
    /** @var array<string, mixed> */
    return test()->get('/lathe/resources/orders?'.$query, [
        'X-Inertia' => 'true',
        'X-Inertia-Partial-Component' => 'Resources/Index',
        'X-Inertia-Partial-Data' => 'table,state,count,tabCounts,summaries,navigationBadges',
        'X-Inertia-Version' => (string) app(HandleInertiaRequests::class)->version(request()),
    ])->assertOk()->json('props');
}

it('names refreshesTable on the column of a field that has it, and on no other', function () {
    expect(Field::select('Status')->options(['a'])->inline()->refreshesTable()->jsonSerialize())->toMatchArray(['refreshesTable' => true])
        ->and(Field::select('Status')->options(['a'])->inline()->jsonSerialize())->not->toHaveKey('refreshesTable');
});

it("marks Orders' Status to reload the list after a save", function () {
    $columns = collect($this->getJson('/lathe/api/resources/orders')->assertOk()->json('table.columns'))->keyBy('key');

    expect($columns['status']['refreshesTable'] ?? null)->toBeTrue()
        ->and($columns['number'])->not->toHaveKey('refreshesTable');
});

it("reloads the Pending tab's rows, both tab counts and the Revenue summary in one request after a save", function () {
    $order = Order::query()->where('status', 'pending')->orderByDesc('total_cents')->firstOrFail();
    $before = reloadAfterSave('tab=pending&q='.$order->number);
    $tabs = fn (array $props) => collect($props['tabCounts'])->map(fn (array $tab) => $tab['count']['value']);
    // The summary's money text, such as "$3,039,624.48", in cents.
    $revenue = fn (array $props) => (int) round((float) preg_replace('/[^0-9.]/', '', $props['summaries']['allRecords']['total_cents'][0]['value']) * 100);

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status?tab=pending&q={$order->number}", ['value' => 'paid'])->assertOk();
    $after = reloadAfterSave('tab=pending&q='.$order->number);

    expect(collect($before['table']['rows'])->pluck('id')->all())->toContain($order->id)
        ->and(collect($after['table']['rows'])->pluck('id')->all())->not->toContain($order->id)
        ->and($tabs($after)['pending'])->toBe($tabs($before)['pending'] - 1)
        ->and($tabs($after)['paid'])->toBe($tabs($before)['paid'] + 1)
        ->and($revenue($before) - $revenue($after))->toBe((int) $order->total_cents);
});

it("brings the order back to the Pending tab and its count when the save's undo reloads", function () {
    $order = Order::query()->where('status', 'pending')->firstOrFail();
    $before = reloadAfterSave('tab=pending&q='.$order->number);
    $tabs = fn (array $props) => collect($props['tabCounts'])->map(fn (array $tab) => $tab['count']['value']);

    $saved = $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status?tab=pending", ['value' => 'paid'])->assertOk();
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status?tab=pending", ['value' => 'pending', '_undo' => $saved->json('undo')])->assertOk();
    $after = reloadAfterSave('tab=pending&q='.$order->number);

    expect(collect($after['table']['rows'])->pluck('id')->all())->toContain($order->id)
        ->and($tabs($after)->all())->toBe($tabs($before)->all());
});

it('keeps both values of two saves on two rows made one after the other', function () {
    [$first, $second] = Order::query()->where('status', 'pending')->limit(2)->get()->all();

    $this->patchJson("/lathe/api/resources/orders/{$first->id}/field/status?tab=pending", ['value' => 'paid'])->assertOk();
    $this->patchJson("/lathe/api/resources/orders/{$second->id}/field/status?tab=pending", ['value' => 'cancelled'])->assertOk();
    $rows = collect(reloadAfterSave('tab=pending')['table']['rows'])->pluck('id')->all();

    expect([$first->fresh()?->status, $second->fresh()?->status])->toBe(['paid', 'cancelled'])
        ->and($rows)->not->toContain($first->id)
        ->and($rows)->not->toContain($second->id);
});
