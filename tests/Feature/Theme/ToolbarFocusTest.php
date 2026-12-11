<?php

use Lathe\Theme\Contrast;

/** @return list<string> the utilities one rule applies, read from its @apply */
function toolbarFocusRule(string $file, string $selector): array
{
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/{$file}");
    preg_match('/^\s*'.preg_quote($selector, '/').' \{\s*@apply ([^;}]+)/m', $css, $match);

    return preg_split('/\s+/', trim($match[1] ?? '')) ?: [];
}

/**
 * A rule's keyboard focus: its ring width and offset in px, and the colours it draws at full alpha.
 *
 * @param  list<string>  $rule
 * @return array{width: int, offset: int, solid: list<string>}
 */
function toolbarFocusOf(array $rule): array
{
    $focus = ['width' => 0, 'offset' => 0, 'solid' => []];
    foreach ($rule as $utility) {
        if (preg_match('/^focus-visible:ring-(?:(\d+)|\[(\d+)px\])$/', $utility, $match) === 1) {
            $focus['width'] = (int) ($match[1] !== '' ? $match[1] : $match[2]);
        } elseif (preg_match('/^focus-visible:ring-offset-(\d+)$/', $utility, $match) === 1) {
            $focus['offset'] = (int) $match[1];
        } elseif (preg_match('/^focus-visible:(?:ring|border|border-b)-(ring|focus)$/', $utility, $match) === 1) {
            $focus['solid'][] = $match[1];
        }
    }

    return $focus;
}

/** A token's value in app.css's light or dark block, as #rrggbb. */
function toolbarFocusToken(string $name, string $mode): string
{
    $css = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');
    $block = substr($css, (int) strpos($css, $mode === 'light' ? ':where(:root) {' : "\n.dark {"));
    preg_match('/--'.preg_quote($name, '/').':\s*(#[0-9a-f]{6});/', substr($block, 0, (int) strpos($block, '}')), $match);

    return $match[1];
}

// The toolbar's Group control is a select trigger beside the Filter button. .lathe-group sits in
// app.css over every style's select rule, so its focus is the style's select focus with
// .lathe-group's on top, and then the rule app.css keys to the style's body class; it should
// ring as wide as Filter's, with a colour at 3:1 on the card the toolbar sits in.
it('rings the toolbar Group control as Filter beside it rings', function (string $style) {
    $filter = toolbarFocusOf(toolbarFocusRule("styles/style-{$style}.css", '.cn-button'));
    $select = toolbarFocusOf(toolbarFocusRule("styles/style-{$style}.css", '.cn-select-trigger'));
    $own = toolbarFocusOf([...toolbarFocusRule('app.css', '.lathe-group'), ...toolbarFocusRule('app.css', ".style-{$style} .lathe-group")]);
    $group = [
        'width' => $own['width'] ?: $select['width'],
        'offset' => $own['offset'] ?: $select['offset'],
        'solid' => [...$select['solid'], ...$own['solid']],
    ];

    expect($filter['width'])->toBeGreaterThan(0)
        ->and([$group['width'], $group['offset']])->toBe([$filter['width'], $filter['offset']])
        ->and($group['solid'])->not->toBeEmpty();
    foreach (['light', 'dark'] as $mode) {
        foreach (array_unique($group['solid']) as $token) {
            expect(Contrast::ratio(toolbarFocusToken($token, $mode), toolbarFocusToken('card', $mode)))->toBeGreaterThanOrEqual(3.0);
        }
    }
})->with(['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera']);
