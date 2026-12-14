<?php

namespace Lathe\Field;

use Closure;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Lathe\Field\Contracts\Cover;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Support\ConfigStore;
use Lathe\Uploads\UploadHandler;

/**
 * A raster image. SVG is left out of the defaults because an SVG can carry script, and the
 * server does no image processing: the browser downsizes a wide image before it uploads.
 */
class ImageField extends FileField implements Cover
{
    protected string $component = 'image-field';

    protected ?int $maxFiles = null;

    /** @var list<string> */
    protected array $acceptedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'];

    /**
     * @param  string|(Closure(Model): mixed)|null  $attribute  a Closure makes a computed field
     * @param  (Closure(Model): (string|int|float|bool|null))|null  $resolver
     */
    public function __construct(string $label, string|Closure|null $attribute = null, ?Closure $resolver = null)
    {
        parent::__construct($label, $attribute, $resolver);

        $this->options = [
            ...$this->options,
            'indexWidth' => 32,
            'detailWidth' => 128,
            'maxWidth' => null,
            'rounded' => false,
            'squared' => false,
            'aspect' => null,
        ];
    }

    /**
     * Shrink an image wider than this many pixels in the browser before it uploads.
     */
    public function maxWidth(int $pixels): static
    {
        return $this->option('maxWidth', $pixels);
    }

    public function detailWidth(int $pixels): static
    {
        return $this->option('detailWidth', $pixels);
    }

    public function rounded(): static
    {
        return $this->option('squared', false)->option('rounded', true);
    }

    public function squared(): static
    {
        return $this->option('rounded', false)->option('squared', true);
    }

    /**
     * The display ratio, such as "16/9".
     */
    public function aspect(string $ratio): static
    {
        return $this->option('aspect', $ratio);
    }

    /**
     * Hold up to this many photos in a JSON list column (cast it to array on the model). A stored
     * http(s) URL is a remote photo: the panel shows it, and the field never fetches or deletes it.
     */
    public function multiple(int $max): static
    {
        if ($max < 1) {
            throw new InvalidArgumentException('A multiple image field must hold at least one file.');
        }

        $this->mutate();
        $this->maxFiles = $max;

        return $this;
    }

    public function isMultiple(): bool
    {
        return $this->maxFiles !== null;
    }

    public function isRounded(): bool
    {
        return $this->options['rounded'] === true;
    }

    public function isSquared(): bool
    {
        return $this->options['squared'] === true;
    }

    public function resolveThumbnailUrl(object $record): ?string
    {
        $file = $this->resolve($record);

        if ($this->isMultiple()) {
            $file = is_array($file) ? ($file[0] ?? null) : null;
        }

        if (! is_array($file)) {
            return null;
        }

        $url = $file['thumbnail'] ?? $file['preview'];

        return is_string($url) ? $url : null;
    }

    public function resolveAvatar(object $record): Avatar
    {
        return new Avatar($this->resolveThumbnailUrl($record), null, [], $this->isRounded());
    }

    /**
     * A multiple field submits the whole list in order: a file object kept from the stored list or
     * the id of a finished upload. A key left out or null keeps the list, and an empty list clears
     * it unless the field is not deletable.
     */
    public function fill(LatheRequest $request, object $model, ?string $requestAttribute = null): ?Closure
    {
        $requestAttribute ??= $this->attribute;

        if (! $this->isMultiple() || ! $model instanceof Model || $this->fillCallback !== null || ($model->exists && $this->isImmutable($request, $model))) {
            return parent::fill($request, $model, $requestAttribute);
        }

        $items = $request->input($requestAttribute);

        if ($items === null) {
            return null;
        }

        $stored = $this->storedPaths($model);
        $refused = fn () => ValidationException::withMessages([$requestAttribute => Lathe::__('The upload does not fit this field.')]);

        if (! is_array($items) || ! array_is_list($items)) {
            throw $refused();
        }

        // Check every item before any file is stored, so a refused list leaves nothing behind.
        $uploads = app(UploadHandler::class);
        $entries = [];

        foreach ($items as $item) {
            $entries[] = match (true) {
                is_string($item) && $item !== '' => $this->attachableUpload($request, $uploads, $item, $requestAttribute),
                is_array($item) && is_string($item['path'] ?? null) && in_array($item['path'], $stored, true) => $item['path'],
                default => throw $refused(),
            };
        }

        // A field that is not deletable offers no Remove, so a list that leaves a stored photo out is forged.
        if (! $this->deletable && array_diff($stored, array_filter($entries, is_string(...))) !== []) {
            throw $refused();
        }

        $paths = array_map(fn (mixed $entry) => is_string($entry) ? $entry : $this->storeFile($request, $model, $uploads->file($entry)), $entries);
        $attached = array_values(array_filter($entries, fn (mixed $entry) => ! is_string($entry)));

        $model->setAttribute($this->attribute, $paths);

        return fn () => $this->afterCommit($model, function () use ($request, $model, $uploads, $attached, $stored, $paths) {
            foreach ($attached as $upload) {
                $uploads->cancel($upload);
            }

            if ($this->prunable) {
                foreach (array_diff($stored, $paths) as $removed) {
                    $this->deleteFile($request, $model, $removed);
                }
            }
        });
    }

    /**
     * The photos as the client shows them, one object each. Only URLs are built, so a list never
     * touches the disk, and a remote URL is its own preview.
     */
    public function resolve(object $record, ?string $attribute = null): mixed
    {
        if (! $this->isMultiple()) {
            return parent::resolve($record, $attribute);
        }

        return array_map(function (string $path) {
            $remote = self::isRemote($path);

            return [
                'path' => $path,
                'name' => basename($remote ? (string) parse_url($path, PHP_URL_PATH) : $path),
                'size' => null,
                'preview' => $remote ? $path : $this->fileUrl($this->previewCallback, $path),
                'thumbnail' => $remote ? $path : $this->fileUrl($this->thumbnailCallback, $path),
                'downloadable' => false,
            ];
        }, $this->listOf($this->resolveStored($record, $attribute)));
    }

    public function cell(Model $model): array
    {
        $cell = parent::cell($model);

        if (! $this->isMultiple() || ! is_array($cell['value'])) {
            return $cell;
        }

        $names = array_column($cell['value'], 'name');

        return ['value' => $cell['value'], 'display' => implode(', ', array_filter($names, is_string(...)))];
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return [...parent::jsonSerialize(), ...($this->isMultiple() ? ['multiple' => true, 'maxFiles' => $this->maxFiles] : [])];
    }

    /**
     * A multiple field keeps a list, so it has no one stored path.
     */
    public function storedPath(Model $model): ?string
    {
        return $this->isMultiple() ? null : parent::storedPath($model);
    }

    /**
     * Delete one file, or every disk file of the list when no path is given. A remote URL is never deleted.
     */
    public function deleteFile(LatheRequest $request, Model $model, ?string $path = null): void
    {
        if (! $this->isMultiple()) {
            parent::deleteFile($request, $model, $path);

            return;
        }

        foreach ($path === null ? $this->storedPaths($model) : [$path] as $entry) {
            if (! self::isRemote($entry)) {
                parent::deleteFile($request, $model, $entry);
            }
        }
    }

    /**
     * Allow at most the maximum, whatever a forged request sends.
     *
     * @return list<mixed>
     */
    protected function impliedRules(): array
    {
        // Null passes, since it keeps the stored list as a missing key does.
        return $this->isMultiple() ? ['nullable', 'array', 'max:'.$this->maxFiles] : parent::impliedRules();
    }

    /**
     * @return array<string, string>
     */
    public function getMessages(): array
    {
        if (! $this->isMultiple()) {
            return parent::getMessages();
        }

        return [
            "{$this->attribute}.max" => Lathe::__(':label may hold at most :count files', ['label' => $this->label, 'count' => $this->maxFiles]),
            ...parent::getMessages(),
        ];
    }

    /**
     * @return list<string>
     */
    protected function storedPaths(Model $model): array
    {
        return $this->listOf($model->getAttribute($this->attribute));
    }

    /**
     * @return list<string>
     */
    private function listOf(mixed $value): array
    {
        $value = is_string($value) ? json_decode($value, true) : $value;

        return is_array($value) ? array_values(array_filter($value, fn (mixed $path) => is_string($path) && $path !== '')) : [];
    }

    private static function isRemote(string $path): bool
    {
        return preg_match('#^https?://#i', $path) === 1;
    }

    protected function defaultMaxSizeMb(): int
    {
        return app(ConfigStore::class)->integer('uploads.max_image_size_mb');
    }
}
