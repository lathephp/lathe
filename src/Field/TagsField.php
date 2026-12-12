<?php

namespace Lathe\Field;

use Closure;
use Illuminate\Database\Eloquent\Model;
use Lathe\Http\Requests\LatheRequest;

/**
 * Free typed values, kept as a JSON list, or with separator() as one delimited string.
 */
class TagsField extends Field
{
    protected string $component = 'tags-field';

    public function __construct(string $label, string|Closure|null $attribute = null, ?Closure $resolver = null)
    {
        parent::__construct($label, $attribute, $resolver);
        $this->lifecycle = new class(fn () => $this->options['separator'] ?? null) extends DefaultLifecycle
        {
            public function __construct(protected Closure $separator) {}

            public function present(mixed $raw, object $record, string $attribute): mixed
            {
                $separator = ($this->separator)();

                return TagsField::clean(is_string($raw) && is_string($separator) && $separator !== '' ? explode($separator, $raw) : $raw);
            }

            public function parse(LatheRequest $request, string $attribute): mixed
            {
                $tags = TagsField::clean(parent::parse($request, $attribute));
                $separator = ($this->separator)();

                if (! is_string($separator)) {
                    return $tags;
                }

                // An empty list leaves no empty string in a text column.
                return $tags === [] ? null : implode($separator, $tags);
            }
        };
    }

    /**
     * Keep the tags in one string, joined by the separator, which the form also splits typed text on.
     */
    public function separator(string $separator): static
    {
        return $this->option('separator', $separator);
    }

    /**
     * The tags of a value: each string trimmed, empty ones dropped, the first of a repeat kept.
     *
     * @return list<string>
     */
    public static function clean(mixed $value): array
    {
        $tags = [];

        foreach (is_array($value) ? $value : [] as $tag) {
            $tag = is_string($tag) ? trim($tag) : '';

            if ($tag !== '' && ! in_array($tag, $tags, true)) {
                $tags[] = $tag;
            }
        }

        return $tags;
    }

    protected function impliedRules(): array
    {
        // A required field still refuses null, through its 'required' rule.
        return ['nullable', 'array'];
    }

    public function getRules(FieldContext $context, ?LatheRequest $request = null, ?Model $model = null): array
    {
        // A blank tag reaches validation as null, and clean() drops it.
        return [...parent::getRules($context, $request, $model), "{$this->attribute}.*" => ['nullable', 'string']];
    }
}
