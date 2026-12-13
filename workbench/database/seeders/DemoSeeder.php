<?php

namespace Workbench\Database\Seeders;

use Faker\Factory;
use Faker\Generator;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Spatie\Permission\Models\Permission;
use Workbench\App\Models\Post;
use Workbench\App\Models\Product;
use Workbench\App\Models\User;
use Workbench\Database\Factories\UserFactory;

class DemoSeeder extends Seeder
{
    /**
     * How many orders to seed; lathe:demo-seed --orders sets it.
     */
    public int $orders = 10000;

    protected Generator $faker;

    protected const STATUSES = ['pending', 'paid', 'shipped', 'cancelled'];

    protected const COUNTRIES = ['US', 'GB', 'DE', 'FR', 'NL', 'SE', 'CA', 'AU', 'JP', 'BR'];

    protected const DOMAINS = ['gmail.com', 'example.com', 'outlook.com', 'yahoo.com'];

    /** Only the first orders get items, so the 10 million row seed stays inside its time cap. */
    protected const ORDERS_WITH_ITEMS = 10000;

    protected const CANCELLATION_REASONS = ['Customer changed their mind', 'Payment failed', 'Out of stock', 'Duplicate order'];

    /**
     * Seed the demo store. The same number of orders on the same day gives the same rows:
     * every value comes from mt_rand or Faker seeded with 1, and the dates count back from
     * midnight today.
     */
    public function run(): void
    {
        fake()->unique(true);
        $this->faker = Factory::create();
        $this->faker->seed(1);
        mt_srand(1);

        $this->users();
        $this->permissions();
        $this->customers();
        $this->catalog();
        $this->orders();
        $this->posts();
        $this->collections();
    }

    public function forOrders(int $orders): static
    {
        $this->orders = $orders;

        return $this;
    }

    public function customerCount(): int
    {
        return max(1000, intdiv($this->orders, 100));
    }

    protected function users(): void
    {
        $named = [
            ['Admin User', 'admin@lathephp.com'],
            ['Editor User', 'editor@lathephp.com'],
            ['Guest User', 'guest@lathephp.com'],
            ['Ada Lovelace', 'ada@lathephp.com'],
        ];

        foreach ($named as [$name, $email]) {
            UserFactory::new()->create(['name' => $name, 'email' => $email]);
        }

        UserFactory::new()->count(6)->create();

        // Created after the factory users so Faker's sequence, and the data seeded from it, stays the same.
        User::forceCreate([
            'name' => 'Support User',
            'email' => 'support@lathephp.com',
            'email_verified_at' => now(),
            'password' => 'password',
        ]);
    }

    /**
     * The permissions a role can grant; no role, so the walk starts from nothing.
     */
    protected function permissions(): void
    {
        foreach (['view orders', 'edit orders', 'delete orders', 'view posts', 'view system status'] as $name) {
            Permission::findOrCreate($name, 'web');
        }
    }

    protected function customers(): void
    {
        $now = now();
        $rows = [];

        foreach ([
            ['Ann Taylor', 'ann.taylor@gmail.com', ['tier' => 'gold', 'vat' => 'GB123456789', 'labels' => 'vip, wholesale']],
            ['Anna Kowalski', 'anna.kowalski@gmail.com', ['tier' => 'silver']],
            ['Annette Fox', 'annette.fox@gmail.com', null],
            ['Ada Quinn', 'ada.quinn@example.com', ['vat' => 'US99887766']],
        ] as [$name, $email, $details]) {
            $rows[] = ['name' => $name, 'email' => $email, 'country' => 'US', 'credit' => '100.00', 'details' => $details === null ? null : json_encode($details), 'type' => 'person', 'created_at' => $now, 'updated_at' => $now];
        }

        for ($i = count($rows) + 1; $i <= $this->customerCount(); $i++) {
            $name = $this->faker->name();

            // The number keeps every email unique without Faker's slow unique() at 100,000 rows.
            $rows[] = [
                'name' => $name,
                'email' => Str::slug($name, '.').".{$i}@".self::DOMAINS[mt_rand(0, 3)],
                'country' => self::COUNTRIES[mt_rand(0, 9)],
                'credit' => mt_rand(0, 4) === 0 ? null : number_format(mt_rand(0, 500000) / 100, 2, '.', ''),
                'details' => null,
                // Every fifth customer is a company. Taken from $i, not mt_rand, so the rest of the seed stays the same.
                'type' => $i % 5 === 0 ? 'company' : 'person',
                'created_at' => $now,
                'updated_at' => $now,
            ];

            if (count($rows) === $this->chunk(8)) {
                DB::table('customers')->insert($rows);
                $rows = [];
            }
        }

        DB::table('customers')->insert($rows);
    }

    protected function catalog(): void
    {
        $now = now();

        DB::table('categories')->insert(array_map(
            fn (int $i) => ['name' => "Category {$i}", 'created_at' => $now, 'updated_at' => $now],
            range(1, 20),
        ));

        DB::table('tags')->insert(array_map(
            fn (int $i) => ['name' => $i === 1 ? 'sale' : "tag-{$i}", 'created_at' => $now, 'updated_at' => $now],
            range(1, 50),
        ));

        DB::table('products')->insert(array_map(fn (int $i) => [
            'category_id' => mt_rand(1, 20),
            'name' => ucfirst($this->faker->word().' '.$this->faker->word()),
            'sku' => sprintf('SKU-%05d', $i),
            'price_cents' => mt_rand(100, 50000),
            'created_at' => $now,
            'updated_at' => $now,
        ], range(1, 500)));

        // Tags 2 to 50 only, so product 1 is free to take "sale".
        $taggables = [];

        for ($product = 1; $product <= 100; $product++) {
            foreach ([0, 1] as $position) {
                $taggables[] = [
                    'tag_id' => 2 + ($product * 2 + $position) % 49,
                    'taggable_type' => Product::class,
                    'taggable_id' => $product,
                    'position' => $position,
                    'created_at' => $now,
                    'updated_at' => $now,
                ];
            }
        }

        DB::table('taggables')->insert($taggables);
    }

    protected function orders(): void
    {
        $first = now()->startOfDay()->subDays(364)->getTimestamp();
        $span = 364 * 86400 - 60;
        $step = max(1, intdiv($span, $this->orders));
        $customers = $this->customerCount();
        $chunk = $this->chunk(9);
        $rows = [];
        $items = [];

        for ($i = 0; $i < $this->orders; $i++) {
            // The square root spaces the orders closer toward today, so each period holds more
            // orders than the one before it; the jitter stays inside the order's own slot.
            $slot = ($i + mt_rand(0, $step - 1) / $step) / $this->orders;
            $placed = date('Y-m-d H:i:s', $first + (int) ($span * sqrt($slot)));

            // 7919 shares no factor with 10^8, so every order gets its own 8 digits.
            $customer = mt_rand(1, $customers);
            $status = self::STATUSES[mt_rand(0, 3)];
            // Taken from $i and the placed time, not mt_rand, so the rest of the seed stays the same.
            $cancelled = $status === 'cancelled';
            $rows[] = [
                'customer_id' => $customer,
                'number' => sprintf('ORD-%08d', ($i * 7919 + 12345) % 100000000),
                'status' => $status,
                'total_cents' => mt_rand(500, 250000),
                'placed_at' => $placed,
                'cancelled_at' => $cancelled ? date('Y-m-d H:i:s', strtotime($placed) + 3 * 3600) : null,
                'cancellation_reason' => $cancelled ? self::CANCELLATION_REASONS[$i % count(self::CANCELLATION_REASONS)] : null,
                'created_at' => $placed,
                'updated_at' => $placed,
            ];

            if ($i < self::ORDERS_WITH_ITEMS) {
                for ($line = mt_rand(1, 5); $line > 0; $line--) {
                    $items[] = [
                        'order_id' => $i + 1,
                        'product_id' => mt_rand(1, 500),
                        'quantity' => mt_rand(1, 4),
                        'price_cents' => mt_rand(100, 50000),
                        'created_at' => $placed,
                        'updated_at' => $placed,
                    ];
                }
            }

            if (count($rows) === $chunk) {
                DB::table('orders')->insert($rows);
                $rows = [];
            }
        }

        if ($rows !== []) {
            DB::table('orders')->insert($rows);
        }

        foreach (array_chunk($items, $this->chunk(6)) as $batch) {
            DB::table('order_items')->insert($batch);
        }
    }

    protected function posts(): void
    {
        $now = now();
        $posts = [];

        for ($i = 1; $i <= 200; $i++) {
            $posts[] = [
                'title' => rtrim($this->faker->sentence(4), '.'),
                'status' => mt_rand(0, 1) === 0 ? 'draft' : 'published',
                'body' => $this->faker->paragraph(),
                'created_at' => $now,
                'updated_at' => $now,
                // The last 10 posts are in the trash.
                'deleted_at' => $i > 190 ? $now : null,
            ];
        }

        DB::table('posts')->insert($posts);

        $comments = [];

        for ($i = 1; $i <= 1000; $i++) {
            $onPost = mt_rand(0, 1) === 0;
            $comments[] = [
                'commentable_type' => $onPost ? Post::class : Product::class,
                'commentable_id' => $onPost ? mt_rand(1, 200) : mt_rand(1, 500),
                'body' => $this->faker->sentence(),
                'created_at' => $now,
                'updated_at' => $now,
            ];
        }

        // Product 1's Comments read as a thread: three comments by admin and editor, an hour
        // apart. Taken from the users, not mt_rand, so the rest of the seed stays the same.
        $admin = (int) DB::table('users')->where('email', 'admin@lathephp.com')->value('id');
        $editor = (int) DB::table('users')->where('email', 'editor@lathephp.com')->value('id');
        $thread = [
            [$admin, 'Supplier confirmed the next batch ships this week.', 3],
            [$editor, 'The product photos need a refresh before the sale.', 2],
            [$admin, 'Photos are booked for Thursday.', 1],
        ];

        foreach ($comments as $i => $comment) {
            if ($i < count($thread)) {
                [$user, $body, $hoursAgo] = $thread[$i];
                $at = $now->copy()->subHours($hoursAgo);
                $comments[$i] = ['commentable_type' => Product::class, 'commentable_id' => 1, 'body' => $body, 'user_id' => $user, 'created_at' => $at, 'updated_at' => $at];
            } else {
                // Any other comment that fell on product 1 moves to product 2, so the thread holds three.
                $onProductOne = $comment['commentable_type'] === Product::class && $comment['commentable_id'] === 1;
                $comments[$i] = [...$comment, 'commentable_id' => $onProductOne ? 2 : $comment['commentable_id'], 'user_id' => null];
            }
        }

        foreach (array_chunk($comments, 500) as $batch) {
            DB::table('comments')->insert($batch);
        }
    }

    /**
     * Collections hold products on a join table with no id: "Summer picks" has products 1 to 10
     * at positions 1 to 10, "New in" has 11 to 13, and "Clearance" is empty.
     */
    protected function collections(): void
    {
        $now = now();

        DB::table('collections')->insert(array_map(
            fn (string $name) => ['name' => $name, 'created_at' => $now, 'updated_at' => $now],
            ['Summer picks', 'New in', 'Clearance'],
        ));

        DB::table('collection_product')->insert([
            ...array_map(fn (int $i) => ['collection_id' => 1, 'product_id' => $i, 'position' => $i], range(1, 10)),
            ...array_map(fn (int $i) => ['collection_id' => 2, 'product_id' => $i, 'position' => $i - 10], range(11, 13)),
        ]);
    }

    /**
     * Rows per insert: 5,000, fewer on SQLite, which binds at most 32,766 values a statement.
     *
     * @return int<1, max>
     */
    protected function chunk(int $columns): int
    {
        return DB::connection()->getDriverName() === 'sqlite' ? max(1, intdiv(32766, $columns)) : 5000;
    }
}
