<?php

namespace Lathe\Tests\Feature\Resources;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Gate;
use Workbench\App\Models\Order;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

class OpenOrderPolicy
{
    public function viewAny(User $user): bool
    {
        return true;
    }

    public function view(User $user, Order $order): bool
    {
        return true;
    }

    public function update(User $user, Order $order): bool
    {
        return true;
    }

    public function inlineEdit(User $user, Order $order): bool
    {
        return true;
    }
}

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn (User $user) => true);
    $this->actingAs(User::where('email', 'admin@lathephp.com')->firstOrFail());
});

afterEach(function () {
    Carbon::setTestNow();
});

/**
 * Saves a pending order as Paid and returns the reply's undo token and the record's new token.
 *
 * @return array{0: Order, 1: string, 2: string}
 */
function paidWithUndo(): array
{
    $order = Order::where('status', 'pending')->firstOrFail();
    $reply = test()->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'paid'])->assertOk();

    expect($reply->json('undo'))->toBeString();

    return [$order, (string) $reply->json('undo'), (string) $reply->json('updatedAt')];
}

it("lets an undo that sends the save's token put the order back to Pending, which a paid order otherwise refuses", function () {
    [$order, $undo, $token] = paidWithUndo();

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_updated_at' => $token])->assertUnprocessable();
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_updated_at' => $token, '_undo' => $undo])->assertOk();

    expect($order->fresh()?->status)->toBe('pending');
});

it('grants only the value the save replaced, on that record and field', function () {
    [$order, $undo, $token] = paidWithUndo();
    $other = Order::where('status', 'paid')->whereKeyNot($order->id)->firstOrFail();

    // The token names Pending: Shipped on this order is a normal save, and Pending on another order is refused.
    $this->patchJson("/lathe/api/resources/orders/{$other->id}/field/status", ['value' => 'pending', '_undo' => $undo])->assertUnprocessable();
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/number", ['value' => 'pending', '_undo' => $undo])->assertForbidden();

    expect($other->fresh()?->status)->toBe('paid')
        ->and($order->fresh()?->status)->toBe('paid')
        ->and($token)->not->toBe('');
});

it('refuses a token that was changed or forged', function () {
    [$order, $undo] = paidWithUndo();
    $forged = Crypt::encryptString((string) json_encode(['resource' => 'orders', 'id' => (string) ($order->id + 1), 'field' => 'status', 'value' => 'pending', 'wrote' => 'paid']));
    // A serialized payload, as Crypt::encrypt() writes, is never unserialized.
    $serialized = Crypt::encrypt(['resource' => 'orders', 'id' => (string) $order->id, 'field' => 'status', 'value' => 'pending', 'wrote' => 'paid']);
    // One byte of the ciphertext changed, so its MAC no longer matches.
    $payload = (array) json_decode((string) base64_decode($undo), true);
    $payload['value'] = base64_encode('x'.base64_decode((string) $payload['value']));
    $tampered = base64_encode((string) json_encode($payload));

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => $tampered])->assertUnprocessable();
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => 'not a token'])->assertUnprocessable();
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => $forged])->assertUnprocessable();
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => $serialized])->assertUnprocessable();

    expect($order->fresh()?->status)->toBe('paid');
});

it('refuses the undo once someone else moved the status on', function () {
    [$order, $undo] = paidWithUndo();

    Carbon::setTestNow(now()->addSeconds(5));
    $order->fresh()?->forceFill(['status' => 'cancelled'])->save();

    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => $undo])->assertUnprocessable();

    expect($order->fresh()?->status)->toBe('cancelled');
});

it('undoes two saves in turn, newest first, back to Pending', function () {
    [$order, $first] = paidWithUndo();
    Carbon::setTestNow(now()->addSeconds(2));
    $second = $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'shipped'])->assertOk()->json('undo');

    Carbon::setTestNow(now()->addSeconds(2));
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'paid', '_undo' => $second])->assertOk();
    Carbon::setTestNow(now()->addSeconds(2));
    $this->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => $first])->assertOk();

    expect($order->fresh()?->status)->toBe('pending');
});

it("refuses another user's undo token", function () {
    [$order, $undo] = paidWithUndo();
    $other = User::where('email', 'support@lathephp.com')->firstOrFail();
    // Support may edit orders inline here, so the token is all that differs.
    Gate::policy(Order::class, OpenOrderPolicy::class);

    $this->actingAs($other)->patchJson("/lathe/api/resources/orders/{$order->id}/field/status", ['value' => 'pending', '_undo' => $undo])->assertStatus(422);

    expect($order->fresh()?->status)->toBe('paid');
});
