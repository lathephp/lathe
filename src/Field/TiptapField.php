<?php

namespace Lathe\Field;

use Closure;
use Illuminate\Database\Eloquent\Model;
use InvalidArgumentException;
use Lathe\Field\Concerns\HasAttachments;
use Lathe\Field\Contracts\FilterableField;
use Lathe\Field\Contracts\PreviewsContent;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Support\HtmlSanitizer;
use Lathe\Support\SafeHtml;

/**
 * Rich text from the Tiptap editor, stored as HTML and hidden from the index. The value
 * is cleaned when it is saved, so the column holds clean HTML, and again when it is shown.
 */
class TiptapField extends Field implements FilterableField, PreviewsContent
{
    use HasAttachments;

    /** The toolbar buttons the editor can draw, by the name toolbar() takes. */
    public const array BUTTONS = ['bold', 'italic', 'strike', 'underline', 'link', 'bulletList', 'orderedList', 'blockquote', 'codeBlock', 'horizontalRule', 'undo', 'redo'];

    protected string $component = 'tiptap-field';

    public function __construct(string $label, string|Closure|null $attribute = null, ?Closure $resolver = null)
    {
        parent::__construct($label, $attribute, $resolver);
        $this->hideFromIndex();
        $this->options += ['toolbar' => null];

        // Cleaned on parse, so nullable() compares the clean value and persist() stores it.
        $this->lifecycle = new class extends DefaultLifecycle
        {
            public function parse(LatheRequest $request, string $attribute): mixed
            {
                $value = parent::parse($request, $attribute);

                return is_string($value) ? HtmlSanitizer::clean($value) : $value;
            }
        };
    }

    /**
     * The buttons the editor shows, in this order. Without it the field shows bold, italic,
     * bulletList and horizontalRule. The names are in BUTTONS: an unknown, empty or repeated
     * list throws here, when fields() builds.
     *
     * @param  list<string>  $buttons
     */
    public function toolbar(array $buttons): static
    {
        if ($buttons === []) {
            throw new InvalidArgumentException("The toolbar of the field [{$this->label}] needs at least one button.");
        }

        foreach ($buttons as $index => $button) {
            if (! in_array($button, self::BUTTONS, true)) {
                throw new InvalidArgumentException("The toolbar of the field [{$this->label}] has no button [{$button}].");
            }

            if (in_array($button, array_slice($buttons, 0, $index), true)) {
                throw new InvalidArgumentException("The toolbar of the field [{$this->label}] lists the button [{$button}] twice.");
            }
        }

        return $this->option('toolbar', array_values($buttons));
    }

    public function previewFor(string $value): SafeHtml
    {
        return SafeHtml::from($value);
    }

    /**
     * The detail value is the sanitized HTML. Its display text keeps one line per block,
     * so a long value collapses on the detail page.
     *
     * @return array{value: mixed, display: string}
     */
    public function cell(Model $model): array
    {
        $value = $this->resolveForDisplay($model);

        if (! is_string($value)) {
            return parent::cell($model);
        }

        $html = $this->previewFor($value);
        $lines = (string) preg_replace('#<br\s*/?>|</(p|h[1-6]|li|blockquote|pre|tr|figcaption)>#i', "\n", $html->toHtml());

        return ['value' => $html, 'display' => trim(html_entity_decode(strip_tags($lines), ENT_QUOTES | ENT_HTML5))];
    }
}
