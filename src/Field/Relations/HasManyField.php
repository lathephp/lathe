<?php

namespace Lathe\Field\Relations;

use Closure;

/**
 * The children of a hasMany relation, listed in a panel on detail and created from it.
 */
class HasManyField extends RelationField
{
    protected string $component = 'has-many-field';

    public function __construct(string $label, string|Closure|null $attribute = null, ?Closure $resolver = null)
    {
        parent::__construct($label, $attribute, $resolver);
        $this->onlyOnDetail();
        $this->options['thread'] = null;
    }

    /**
     * Draw the panel as a thread: its records as entries with their author, time and fields,
     * oldest first, and the related Resource's create form under them. $author names the
     * related model's belongsTo relation to the user who wrote the entry.
     */
    public function asThread(string $author): static
    {
        return $this->option('thread', ['author' => $author]);
    }

    /**
     * The related model's relation to an entry's author, when the panel is a thread.
     */
    public function threadAuthor(): ?string
    {
        /** @var array{author: string}|null $thread */
        $thread = $this->options['thread'];

        return $thread['author'] ?? null;
    }

    public function isThread(): bool
    {
        return $this->options['thread'] !== null;
    }

    public function kind(): string
    {
        return 'hasMany';
    }

    public function createsThroughPanel(): bool
    {
        return true;
    }
}
