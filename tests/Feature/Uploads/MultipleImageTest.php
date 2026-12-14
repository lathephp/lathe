<?php

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Resources\Resource;
use Lathe\Resources\ResourceDefinition;
use Lathe\Testing\LatheTest;
use Lathe\Uploads\PendingUpload;
use Workbench\App\Models\User;
use Workbench\Database\Seeders\DemoSeeder;

beforeEach(function () {
    $this->artisan('migrate')->assertSuccessful();
    $this->seed(DemoSeeder::class);
    Gate::define('viewLathe', fn () => true);
    Schema::create('gallery_docs', function (Blueprint $table) {
        $table->id();
        $table->string('name')->nullable();
        $table->json('photos')->nullable();
        $table->string('cover')->nullable();
        $table->softDeletes();
    });
    Lathe::registerResources(PrunedGalleries::class, KeptGalleries::class, HardGalleries::class, CoverGalleries::class, FixedGalleries::class);
    Storage::fake('local');
    Storage::fake('public');
    GalleryLog::$entries = [];
    $this->actingAs(miAdmin());
});

class GalleryLog
{
    /** @var list<string> */
    public static array $entries = [];
}

class GalleryDoc extends Model
{
    use SoftDeletes;

    public $timestamps = false;

    protected $table = 'gallery_docs';

    protected $guarded = [];

    protected function casts(): array
    {
        return ['photos' => 'array'];
    }
}

class HardGalleryDoc extends Model
{
    public $timestamps = false;

    protected $table = 'gallery_docs';

    protected $guarded = [];

    protected function casts(): array
    {
        return ['photos' => 'array'];
    }
}

/** A gallery of up to five photos whose removed files leave the disk. */
class PrunedGalleries extends Resource
{
    public static function uriKey(): string
    {
        return 'pruned-galleries';
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(GalleryDoc::class)->title('name')->canonical(false)->allowAll();
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::make('Name'), Field::image('Photos', 'photos')->multiple(max: 5)->prunable()];
    }
}

class KeptGalleries extends PrunedGalleries
{
    public static function uriKey(): string
    {
        return 'kept-galleries';
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::make('Name'), Field::image('Photos', 'photos')->multiple(max: 5)];
    }
}

/** A gallery whose photos may be added but not taken off. */
class FixedGalleries extends PrunedGalleries
{
    public static function uriKey(): string
    {
        return 'fixed-galleries';
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::make('Name'), Field::image('Photos', 'photos')->multiple(max: 5)->deletable(false)->prunable()];
    }
}

/** The same gallery on a model without soft deletes. */
class HardGalleries extends PrunedGalleries
{
    public static function uriKey(): string
    {
        return 'hard-galleries';
    }

    protected function configure(ResourceDefinition $definition): ResourceDefinition
    {
        return $definition->model(HardGalleryDoc::class)->title('name')->canonical(false)->allowAll();
    }
}

/** One cover image, the single field the multiple one must leave as it was. */
class CoverGalleries extends PrunedGalleries
{
    public static function uriKey(): string
    {
        return 'cover-galleries';
    }

    public function fields(LatheRequest $request): array
    {
        return [Field::make('Name'), Field::image('Cover', 'cover')->prunable()];
    }
}

function miAdmin(): User
{
    return User::where('email', 'admin@lathephp.com')->firstOrFail();
}

function miPng(): string
{
    return (string) base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
}

/**
 * A completed upload of the admin for the photos field.
 *
 * @param  array<string, mixed>  $attributes
 */
function miUpload(array $attributes = []): PendingUpload
{
    $upload = PendingUpload::create($attributes + [
        'user_id' => (string) miAdmin()->getKey(),
        'field' => 'photos',
        'disk' => 'public',
        'path' => '',
        'original_name' => 'shot.png',
        'size' => strlen(miPng()),
        'status' => PendingUpload::COMPLETE,
    ]);

    Storage::disk('local')->put($upload->folder().'/assembled', miPng());

    return $upload;
}

/** A gallery whose photos are on the public disk. */
function miGallery(int $count = 3, string $class = GalleryDoc::class): Model
{
    $paths = [];

    foreach (range(1, $count) as $number) {
        Storage::disk('public')->put($paths[] = "gallery/p{$number}.png", "bytes {$number}");
    }

    return $class::create(['name' => 'G', 'photos' => $paths]);
}

/** The edit form's value of the photos field. */
function miPhotosValue(Model $doc, string $resource = 'pruned-galleries'): mixed
{
    return collect(LatheTest::resource($resource)->updateFields($doc->getKey())->assertOk()->json('fields'))->firstWhere('key', 'photos')['value'];
}

/** @return list<string> */
function miStored(Model $doc): array
{
    return $doc->fresh()?->photos ?? [];
}

/** Log every call that reaches the public disk's storage. */
function miSpyOnPublicDisk(): void
{
    $fake = Storage::disk('public');
    assert($fake instanceof FilesystemAdapter);
    Storage::set('public', new class($fake->getDriver(), $fake->getAdapter(), $fake->getConfig()) extends FilesystemAdapter
    {
        public function exists($path): bool
        {
            GalleryLog::$entries[] = "exists {$path}";

            return parent::exists($path);
        }

        public function delete($paths): bool
        {
            foreach ((array) $paths as $path) {
                GalleryLog::$entries[] = "delete {$path}";
            }

            return parent::delete($paths);
        }

        public function url($path): string
        {
            GalleryLog::$entries[] = "url {$path}";

            return parent::url($path);
        }
    });
}

// Attach

it('stores three finished uploads as a list of disk paths in the submitted order', function () {
    $ids = [miUpload()->id, miUpload()->id, miUpload()->id];

    $id = LatheTest::resource('pruned-galleries')->store(['name' => 'A', 'photos' => $ids])->assertCreated()->json('id');

    $stored = miStored(GalleryDoc::findOrFail($id));

    expect($stored)->toHaveCount(3)
        ->and($stored[0])->toMatch('/^[A-Za-z0-9]{40}\.png$/')
        ->and(Storage::disk('public')->allFiles())->toEqualCanonicalizing($stored)
        ->and(PendingUpload::count())->toBe(0);

    $value = miPhotosValue(GalleryDoc::findOrFail($id));

    expect(array_column($value, 'path'))->toBe($stored)
        ->and($value[1])->toBe([
            'path' => $stored[1],
            'name' => $stored[1],
            'size' => null,
            'preview' => '/storage/'.$stored[1],
            'thumbnail' => '/storage/'.$stored[1],
            'downloadable' => false,
        ]);
});

it('appends an upload at its position among the kept files', function () {
    $doc = miGallery(2);
    $value = miPhotosValue($doc);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => [$value[0], miUpload()->id, $value[1]]])->assertOk();

    $stored = miStored($doc);

    expect($stored)->toHaveCount(3)
        ->and($stored[0])->toBe('gallery/p1.png')
        ->and($stored[1])->toMatch('/^[A-Za-z0-9]{40}\.png$/')
        ->and($stored[2])->toBe('gallery/p2.png')
        ->and(Storage::disk('public')->get($stored[1]))->toBe(miPng());
});

// The maximum

it('answers 422 for a sixth item and keeps the record', function () {
    $doc = miGallery(1);
    $value = miPhotosValue($doc);
    $items = [$value[0], ...array_map(fn () => miUpload()->id, range(1, 5))];

    $response = LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => $items])->assertUnprocessable();

    expect($response->json('errors.photos.0'))->toBe('Photos may hold at most 5 files')
        ->and(miStored($doc))->toBe(['gallery/p1.png']);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => array_slice($items, 0, 5)])->assertOk();

    expect(miStored($doc))->toHaveCount(5);
});

// Keep, reorder and remove

it('keeps two of three files in order and deletes the removed file after the save when prunable', function () {
    $doc = miGallery(3);
    $value = miPhotosValue($doc);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => [$value[2], $value[0]]])->assertOk();

    expect(miStored($doc))->toBe(['gallery/p3.png', 'gallery/p1.png'])
        ->and(Storage::disk('public')->exists('gallery/p2.png'))->toBeFalse()
        ->and(Storage::disk('public')->exists('gallery/p1.png'))->toBeTrue()
        ->and(Storage::disk('public')->exists('gallery/p3.png'))->toBeTrue();
});

it('keeps every file on the disk when the field is not prunable', function () {
    $doc = miGallery(3);
    $value = miPhotosValue($doc, 'kept-galleries');

    LatheTest::resource('kept-galleries')->update($doc->getKey(), ['photos' => [$value[0]]])->assertOk();

    expect(miStored($doc))->toBe(['gallery/p1.png'])
        ->and(Storage::disk('public')->allFiles())->toHaveCount(3);
});

it('keeps the list when the key is absent and clears it, deleting the files, for an empty list', function () {
    $doc = miGallery(2);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['name' => 'Renamed'])->assertOk();

    expect(miStored($doc))->toBe(['gallery/p1.png', 'gallery/p2.png'])
        ->and(Storage::disk('public')->allFiles())->toHaveCount(2);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => []])->assertOk();

    expect(miStored($doc))->toBe([])
        ->and(Storage::disk('public')->allFiles())->toBe([]);
});

it('keeps the list when the request sends null for it', function () {
    $doc = miGallery(2);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['name' => 'Renamed', 'photos' => null])->assertOk();

    expect(miStored($doc))->toBe(['gallery/p1.png', 'gallery/p2.png'])
        ->and(Storage::disk('public')->allFiles())->toHaveCount(2);
});

it('refuses to take a photo off a field that is not deletable, and still adds one', function () {
    $doc = miGallery(3);
    $value = miPhotosValue($doc, 'fixed-galleries');

    LatheTest::resource('fixed-galleries')->update($doc->getKey(), ['photos' => [$value[0], $value[2]]])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('photos');
    LatheTest::resource('fixed-galleries')->update($doc->getKey(), ['photos' => []])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('photos');

    expect(miStored($doc))->toBe(['gallery/p1.png', 'gallery/p2.png', 'gallery/p3.png'])
        ->and(Storage::disk('public')->allFiles())->toHaveCount(3);

    LatheTest::resource('fixed-galleries')->update($doc->getKey(), ['photos' => [...$value, miUpload()->id]])->assertOk();

    expect(miStored($doc))->toHaveCount(4);
});

// Files the request may not attach

it('answers 422 and changes nothing for a file, an upload or a type the field refuses', function (string $case) {
    $doc = miGallery(1);
    $kept = miPhotosValue($doc)[0];
    $upload = miUpload(match ($case) {
        'another user' => ['user_id' => (string) User::where('email', 'editor@lathephp.com')->firstOrFail()->getKey()],
        'unfinished' => ['status' => PendingUpload::PENDING],
        default => [],
    });
    $item = match ($case) {
        'foreign file' => [...$kept, 'path' => 'gallery/other.png'],
        'file without a path' => ['name' => 'x.png'],
        'a url that is not stored' => [...$kept, 'path' => 'https://cdn.example.test/forged.jpg'],
        'a number' => 7,
        default => $upload->id,
    };
    Storage::disk('public')->put('gallery/other.png', 'not ours');

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => [$kept, $item]])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('photos');

    expect(miStored($doc))->toBe(['gallery/p1.png'])
        ->and(Storage::disk('public')->exists('gallery/other.png'))->toBeTrue()
        ->and(Storage::disk('public')->allFiles())->toHaveCount(2)
        ->and(PendingUpload::find($upload->id))->not->toBeNull();
})->with(['another user', 'unfinished', 'foreign file', 'file without a path', 'a url that is not stored', 'a number']);

// Remote URLs

it('lists a stored URL as a remote entry and never fetches or deletes it', function () {
    $url = 'https://cdn.example.test/a.jpg';
    $doc = GalleryDoc::create(['name' => 'G', 'photos' => [$url]]);
    miSpyOnPublicDisk();

    $value = miPhotosValue($doc);

    expect($value)->toBe([['path' => $url, 'name' => 'a.jpg', 'size' => null, 'preview' => $url, 'thumbnail' => $url, 'downloadable' => false]]);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => [$value[0], miUpload()->id]])->assertOk();

    $stored = miStored($doc);

    expect($stored)->toHaveCount(2)
        ->and($stored[0])->toBe($url);

    LatheTest::resource('pruned-galleries')->update($doc->getKey(), ['photos' => []])->assertOk();

    $remote = array_filter(GalleryLog::$entries, fn (string $entry) => str_contains($entry, 'cdn.example.test'));

    expect($remote)->toBe([])
        ->and(GalleryLog::$entries)->toContain('delete '.$stored[1]);
});

it('does not delete a remote entry when the record is deleted', function () {
    $url = 'https://cdn.example.test/a.jpg';
    Storage::disk('public')->put('gallery/p1.png', 'one');
    $doc = HardGalleryDoc::create(['name' => 'G', 'photos' => ['gallery/p1.png', $url]]);
    miSpyOnPublicDisk();

    LatheTest::resource('hard-galleries')->delete($doc->getKey())->assertOk();

    expect(GalleryLog::$entries)->toBe(['delete gallery/p1.png'])
        ->and(Storage::disk('public')->exists('gallery/p1.png'))->toBeFalse();
});

// Deleting the record

it('deletes the files of a force-deleted record when prunable and keeps a soft-deleted one', function () {
    $doc = miGallery(2);

    LatheTest::resource('pruned-galleries')->delete($doc->getKey())->assertOk();

    expect(Storage::disk('public')->allFiles())->toHaveCount(2);

    LatheTest::resource('pruned-galleries')->forceDelete($doc->getKey())->assertOk();

    expect(Storage::disk('public')->allFiles())->toBe([]);
});

it('deletes the files of a hard-deleted record when prunable', function () {
    $doc = miGallery(2, HardGalleryDoc::class);

    LatheTest::resource('hard-galleries')->delete($doc->getKey())->assertOk();

    expect(Storage::disk('public')->allFiles())->toBe([]);
});

it('keeps the files of a deleted record when the field is not prunable', function () {
    $doc = miGallery(2);

    LatheTest::resource('kept-galleries')->forceDelete($doc->getKey())->assertOk();

    expect(Storage::disk('public')->allFiles())->toHaveCount(2);
});

it('leaves the photos out of a replica', function () {
    $doc = miGallery(2);

    expect(PrunedGalleries::replicate($doc)->photos)->toBeNull();
});

// The per-file routes

it('answers 404 on the file routes for a multiple field', function () {
    $doc = miGallery(1);

    $this->get("/lathe/api/resources/pruned-galleries/{$doc->getKey()}/download/photos")->assertNotFound();
    $this->deleteJson("/lathe/api/resources/pruned-galleries/{$doc->getKey()}/field/photos")->assertNotFound();

    expect(miStored($doc))->toBe(['gallery/p1.png'])
        ->and(Storage::disk('public')->exists('gallery/p1.png'))->toBeTrue();
});

// The field

it('lists the files in the index cell as names joined by a comma and sends no download', function () {
    miGallery(2);

    $cell = LatheTest::resource('pruned-galleries')->index()->assertOk()->json('table.rows.0.cells.photos');

    expect($cell['display'])->toBe('p1.png, p2.png')
        ->and(array_column($cell['value'], 'path'))->toBe(['gallery/p1.png', 'gallery/p2.png'])
        ->and($cell)->not->toHaveKey('download');
});

it('rejects a maximum under one', function () {
    expect(fn () => Field::image('Photos')->multiple(max: 0))->toThrow(InvalidArgumentException::class);
});

it('tells the browser a multiple field takes up to N files and leaves a single one as it was', function () {
    $multiple = Field::image('Photos', 'photos')->multiple(max: 5)->jsonSerialize();
    $single = Field::image('Photo', 'photo')->jsonSerialize();

    expect($multiple)->toMatchArray(['multiple' => true, 'maxFiles' => 5, 'component' => 'image-field'])
        ->and($single)->not->toHaveKey('multiple')
        ->and($single)->not->toHaveKey('maxFiles')
        ->and(array_keys($multiple))->toBe([...array_keys($single), 'multiple', 'maxFiles']);
});

it('takes the first photo as the thumbnail of a multiple field', function () {
    $field = Field::image('Photos', 'photos')->multiple(max: 5);

    expect($field->resolveThumbnailUrl(new GalleryDoc(['photos' => ['a.png', 'b.png']])))->toBe('/storage/a.png')
        ->and($field->resolveThumbnailUrl(new GalleryDoc(['photos' => []])))->toBeNull();
});

it('still saves one upload to a single image field', function () {
    $upload = miUpload(['field' => 'cover']);

    $id = LatheTest::resource('cover-galleries')->store(['name' => 'A', 'cover' => $upload->id])->assertCreated()->json('id');
    $cover = (string) GalleryDoc::findOrFail($id)->cover;

    expect($cover)->toMatch('/^[A-Za-z0-9]{40}\\.png$/')
        ->and(Storage::disk('public')->get($cover))->toBe(miPng());

    $value = collect(LatheTest::resource('cover-galleries')->updateFields($id)->assertOk()->json('fields'))->firstWhere('key', 'cover')['value'];

    expect($value['path'])->toBe($cover);
});
