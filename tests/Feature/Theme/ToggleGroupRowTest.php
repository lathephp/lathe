<?php

const TOGGLE_ROW_STYLES = ['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera'];

/** @return list<string> the utilities a style's rule for one cn-* class applies */
function toggleRowStyleRule(string $style, string $class): array
{
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    if (preg_match('/^\s*\.'.preg_quote($class, '/').' \{\s*@apply ([^;}]+)/m', $css, $match) !== 1) {
        return [];
    }

    return preg_split('/\s+/', trim($match[1])) ?: [];
}

/**
 * The utilities of app.css's top-level panel rules that reach a selector in one style: the rules
 * for every style first, then those keyed to the style's body class, which are more specific.
 *
 * @return list<string>
 */
function toggleRowPanelRules(string $style, string $selector): array
{
    $css = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');
    preg_match_all('/^ {2}([^\s@\/{}][^{}]*?)\s*\{\s*@apply ([^;]+);\s*\}/m', $css, $rules, PREG_SET_ORDER);

    $every = [];
    $own = [];
    foreach ($rules as [, $selectors, $body]) {
        foreach (preg_split('/,(?![^(]*\))/', $selectors) ?: [] as $each) {
            $each = trim($each);
            $scoped = str_starts_with($each, ".style-{$style} ");
            $each = $scoped ? substr($each, strlen(".style-{$style} ")) : $each;

            if ($each === $selector) {
                $scoped ? array_push($own, ...preg_split('/\s+/', trim($body))) : array_push($every, ...preg_split('/\s+/', trim($body)));
                break;
            }
        }
    }

    return [...$every, ...$own];
}

/** The last height a list of utilities sets with no variant, in px. */
function toggleRowHeight(array $utilities): ?float
{
    $height = null;
    foreach ($utilities as $utility) {
        if (preg_match('/^(?:h|size)-(?:\[(\d+)px\]|([\d.]+))$/', $utility, $match) === 1) {
            $height = $match[1] !== '' ? (float) $match[1] : (float) $match[2] * 4;
        }
    }

    return $height;
}

/**
 * The border colour token a control rests with, per mode, from its utilities in cascade order. A
 * focus-visible border is the style's focus paint, so it is left out.
 *
 * @return array{light: ?string, dark: ?string}
 */
function toggleRowBorder(array $utilities): array
{
    $border = ['light' => null, 'dark' => null];
    foreach ($utilities as $utility) {
        if (preg_match('/^(dark:)?(?:not-focus-visible:)?border-(border|input|ring|transparent)$/', $utility, $match) === 1) {
            if ($match[1] === '') {
                $border['light'] = $match[2];
            }
            $border['dark'] = $match[2];
        }
    }

    return $border;
}

const TOOLBAR_SEGMENT = '.lathe-toolbar [data-slot="toggle-group-item"]:not(:where([role="dialog"], [role="alertdialog"]) *)';

// The toolbar pins its ghost buttons at 30 px (.lathe-toolbar .lathe-button.cn-button-size-sm), so
// Table/Board, an sm toggle that is 24 to 36 px tall by style, takes 30 px too. Its segments take the
// Filter outline button's border, not the darker field border of the kit's outline toggle.
it("draws the toolbar's segments at its buttons' height and border", function (string $style) {
    $segment = [...toggleRowStyleRule($style, 'cn-toggle-size-sm'), ...toggleRowPanelRules($style, TOOLBAR_SEGMENT)];
    $border = [...toggleRowStyleRule($style, 'cn-toggle-variant-outline'), ...toggleRowPanelRules($style, TOOLBAR_SEGMENT)];

    expect(toggleRowHeight($segment))->toBe(30.0)
        ->and(toggleRowBorder($border))->toBe(toggleRowBorder(toggleRowStyleRule($style, 'cn-button-variant-outline')));
})->with(TOGGLE_ROW_STYLES);

// On a dashboard the range group sits between the outline Refresh icon button and Customize, both
// the style's default size. At md and up its segments are as tall as those and take their border;
// a phone keeps the picker's own max-md height.
it("draws the dashboard range picker at its header buttons' height and border", function (string $style) {
    $source = (string) file_get_contents(dirname(__DIR__, 3).'/resources/js/pages/Dashboard.tsx');
    preg_match('/function RangePicker\(.*?<ToggleGroupItem\b(.*?)>/s', $source, $item);
    $size = preg_match('/\ssize="(\w+)"/', $item[1] ?? '', $match) === 1 ? $match[1] : 'sm';
    preg_match('/\sclassName="([^"]*)"/', $item[1] ?? '', $class);
    $wide = array_filter(preg_split('/\s+/', $class[1] ?? '') ?: [], fn (string $utility) => ! str_starts_with($utility, 'max-md:'));

    $segment = [...toggleRowStyleRule($style, "cn-toggle-size-{$size}"), ...toggleRowPanelRules($style, '.lathe-dashboard-actions [data-slot="toggle-group-item"]'), ...$wide];
    $border = [...toggleRowStyleRule($style, 'cn-toggle-variant-outline'), ...toggleRowPanelRules($style, '.lathe-dashboard-actions [data-slot="toggle-group-item"]'), ...$wide];
    $button = toggleRowHeight(toggleRowStyleRule($style, 'cn-button-size-default'));

    expect($button)->toBe(toggleRowHeight(toggleRowStyleRule($style, 'cn-button-size-icon')))
        ->and(toggleRowHeight($segment))->toBe($button)
        ->and(toggleRowBorder($border))->toBe(toggleRowBorder(toggleRowStyleRule($style, 'cn-button-variant-outline')));
})->with(TOGGLE_ROW_STYLES);

// Group is a select trigger dressed as one of the toolbar's ghost buttons. In the muted colour, at a
// weight under the buttons' and in sentence case beside sera's uppercase labels, it read as disabled.
it("labels the toolbar's Group control as its buttons", function (string $style) {
    $group = [...toggleRowStyleRule($style, 'cn-select-trigger'), ...toggleRowPanelRules($style, '.lathe-group')];
    $button = toggleRowStyleRule($style, 'cn-button');
    $last = fn (array $utilities) => array_slice(array_values(preg_grep('/^font-(normal|medium|semibold|bold)$/', ['font-normal', ...$utilities]) ?: []), -1)[0];

    expect(preg_grep('/^text-muted-foreground$/', $group))->toBe([])
        ->and($last($group))->toBe($last($button))
        ->and(in_array('uppercase', $group, true))->toBe(in_array('uppercase', $button, true));
})->with(TOGGLE_ROW_STYLES);
