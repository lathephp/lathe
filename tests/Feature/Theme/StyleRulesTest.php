<?php

use Lathe\Theme\Contrast;

const STYLE_RULES_STYLES = ['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera'];

/** @return list<string> the utilities a style's rule for one cn-* class applies */
function styleRule(string $style, string $class): array
{
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    if (preg_match('/^\s*\.'.preg_quote($class, '/').' \{\s*@apply ([^;}]+)/m', $css, $match) !== 1) {
        return [];
    }

    return preg_split('/\s+/', trim($match[1])) ?: [];
}

it('fills an indeterminate checkbox as it fills a checked one', function (string $style) {
    $rule = styleRule($style, 'cn-checkbox');
    $fills = array_filter($rule, fn (string $utility) => preg_match('/^(dark:)?data-checked:(bg|text|border)-/', $utility) === 1);

    expect($fills)->not->toBeEmpty();
    foreach ($fills as $fill) {
        expect($rule)->toContain(str_replace('data-checked:', 'data-indeterminate:', $fill));
    }
})->with(STYLE_RULES_STYLES);

it('dims a disabled nova checkbox and radio to its own 70 percent over the kit default', function (string $class) {
    expect(styleRule('nova', $class))->toContain('data-disabled:opacity-70!');
})->with(['cn-checkbox', 'cn-radio-group-item']);

it('holds the focus ring of each kit part in its style rule', function (string $style, string $class) {
    $rings = array_filter(styleRule($style, $class), fn (string $utility) => preg_match('/^(?:dark:)?(?:focus-visible|group-data-\[focused=true\]\/day):(?:[\w-]+:)*(?:ring-|border-(?:[a-z]-)?ring)/', $utility) === 1);

    expect($rings)->not->toBeEmpty();
})->with(STYLE_RULES_STYLES)->with(['cn-toggle', 'cn-badge', 'cn-item', 'cn-tabs-trigger', 'cn-scroll-area-viewport', 'cn-calendar-day-button', 'cn-input-otp-slot']);

// Base UI never sets data-active on an OTP slot, so a ring keyed to it never showed.
// Sera draws its slot as an underline, whose focus look is the bottom border.
it('keys the OTP slot ring to the focus and to an invalid value', function (string $style) {
    $rule = implode(' ', styleRule($style, 'cn-input-otp-slot'));

    expect($rule)->not->toContain('data-[active=true]')
        ->toMatch('/(^| )focus-visible:(ring-|border-(b-)?ring)/')
        ->toMatch('/(^| )(focus-visible:)?aria-invalid:/');
})->with(STYLE_RULES_STYLES);

// Nova rings a control you press with a gap in its focus colour.
it('rings a nova control you press with the offset focus ring', function (string $class, string $on = 'focus-visible') {
    $rule = styleRule('nova', $class);

    expect($rule)->toContain("{$on}:ring-2", "{$on}:ring-focus", "{$on}:ring-offset-2", "{$on}:ring-offset-background")
        ->and(array_values(preg_grep("/^{$on}:(ring-(\\d|\\[)|ring-ring|border-ring)/", $rule) ?: []))->toBe(["{$on}:ring-2"]);
})->with(['cn-button', 'cn-toggle', 'cn-toggle-group-item', 'cn-checkbox', 'cn-radio-group-item', 'cn-switch', ['cn-slider-thumb', 'has-focus-visible'], 'cn-calendar-day-button', 'cn-badge', 'cn-tabs-trigger', 'cn-accordion-trigger', 'cn-navigation-menu-trigger', 'cn-navigation-menu-link']);

// Base UI moves the focus to a range input inside the slider thumb, so the thumb itself
// never matches focus-visible; it rings while the input inside it has the focus.
it('rings a slider thumb while the input inside it has the focus', function (string $style) {
    $rule = styleRule($style, 'cn-slider-thumb');

    expect(preg_grep('/^focus-visible:/', $rule))->toBe([])
        ->and(preg_grep('/^has-focus-visible:ring-/', $rule))->not->toBeEmpty();
})->with(STYLE_RULES_STYLES);

// Nova rings a field you type in with its border and a 1 px ring in the ring colour.
it('rings a nova field you type in with its border', function (string $class) {
    $rule = implode(' ', styleRule('nova', $class));

    expect($rule)->toMatch('/(^| )(focus-visible|has-\[\[data-slot=input-group-control\]:focus-visible\]):border-ring( |$)/')
        ->toMatch('/(^| )(focus-visible|has-\[\[data-slot=input-group-control\]:focus-visible\]):ring-1( |$)/')
        ->toMatch('/(^| )(focus-visible|has-\[\[data-slot=input-group-control\]:focus-visible\]):ring-ring( |$)/')
        ->not->toMatch('/focus-visible\]?:ring-(3|2|\[)/');
})->with(['cn-input', 'cn-textarea', 'cn-select-trigger', 'cn-native-select', 'cn-input-otp-slot', 'cn-input-group']);

// A choice card is a field label holding a field: it rings while the control inside has the
// focus, in a full colour, and the control drops its own ring so one ring shows.
it('rings a choice card while the control inside it has the focus', function (string $style) {
    $on = 'has-[>[data-slot=field]]:has-[:focus-visible]';
    $rule = styleRule($style, 'cn-field-label');

    expect(array_intersect(["{$on}:border-ring", "{$on}:ring-focus"], $rule))->not->toBeEmpty()
        ->and(array_values(array_filter($rule, fn (string $utility) => str_starts_with($utility, "{$on}:ring-") && preg_match('/^ring-(\d|\[)/', substr($utility, strlen($on) + 1)) === 1)))->toHaveCount(1);
})->with(STYLE_RULES_STYLES);

it('rings a nova choice card with the offset focus ring', function () {
    $on = 'has-[>[data-slot=field]]:has-[:focus-visible]';

    expect(styleRule('nova', 'cn-field-label'))->toContain("{$on}:ring-2", "{$on}:ring-focus", "{$on}:ring-offset-2", "{$on}:ring-offset-background")
        ->not->toContain("{$on}:border-ring");
});

// The style's prefix makes a control's own focus-visible rule outrank the group-has one, so
// each utility that undoes it inside a focused card needs the important flag to win.
it('drops a control\'s own ring inside a choice card that has the focus', function (string $style, string $class) {
    $rule = styleRule($style, $class);
    $undo = preg_grep('/^group-has-\[:focus-visible\]\/field-label:/', $rule) ?: [];

    expect($rule)->toContain('group-has-[:focus-visible]/field-label:ring-0!');
    foreach ($undo as $utility) {
        expect($utility)->toEndWith('!');
    }
})->with(STYLE_RULES_STYLES)->with(['cn-checkbox', 'cn-radio-group-item', 'cn-switch']);

// The CodeEditor draws its box with cn-textarea, but the focus sits in CodeMirror's content
// inside it, so the box shows the textarea's ring through focus-within.
it('rings a box holding the focus as it rings a focused textarea', function (string $style) {
    $rule = styleRule($style, 'cn-textarea');
    $rings = preg_grep('/^focus-visible:/', $rule) ?: [];

    expect($rings)->not->toBeEmpty();
    foreach ($rings as $ring) {
        expect($rule)->toContain(str_replace('focus-visible:', 'focus-within:', $ring));
    }
})->with(STYLE_RULES_STYLES);

// The sidebar tokens are full colours, so hsl() around one made the outline's shadow invalid.
it('outlines a sidebar button with the sidebar border colour itself', function (string $style) {
    $rule = implode(' ', styleRule($style, 'cn-sidebar-menu-button-variant-outline'));

    expect($rule)->toContain('var(--sidebar-border)')->not->toContain('hsl(');
})->with(STYLE_RULES_STYLES);

it('animates a skeleton from its style, and holds it still for reduced motion', function (string $style) {
    $rule = styleRule($style, 'cn-skeleton');

    expect(preg_grep('/^animate-(?!none)/', $rule))->not->toBeEmpty()
        ->and($rule)->toContain('motion-reduce:animate-none');
})->with(STYLE_RULES_STYLES);

// A switch thumb slides along the physical x axis, so under right to left it slides the other way.
it('slides a checked switch thumb toward the leading end under right to left', function (string $style) {
    $rule = styleRule($style, 'cn-switch-thumb');
    $slides = preg_grep('/:translate-x-(?!0$)/', $rule) ?: [];

    expect($slides)->not->toBeEmpty();
    foreach ($slides as $slide) {
        expect($rule)->toContain('rtl:'.preg_replace('/:translate-x-/', ':-translate-x-', $slide));
    }
})->with(STYLE_RULES_STYLES);

// From sm up the header sets its media beside the text. With two implicit auto columns the free
// space split between them, so the title began 90 to 145 px right of a 64 px media. The media's
// column is as wide as the media, and the title starts one column gap after it.
it('sizes the media column of an alert dialog header to the media', function (string $style) {
    expect(styleRule($style, 'cn-alert-dialog-header'))->toContain('sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-cols-[auto_1fr]');
})->with(STYLE_RULES_STYLES);

/** A light token from app.css's :where(:root) block, as #rrggbb. */
function styleRulesLightToken(string $name): string
{
    $css = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');
    $root = substr($css, (int) strpos($css, ':where(:root) {'));
    preg_match('/--'.preg_quote($name, '/').':\s*(#[0-9a-f]{6});/', substr($root, 0, (int) strpos($root, '}')), $match);

    return $match[1];
}

/** $hex at $alpha percent over $ground, as #rrggbb. */
function styleRulesOver(string $hex, int $alpha, string $ground): string
{
    $mix = fn (int $at) => (int) round(hexdec(substr($hex, $at, 2)) * $alpha / 100 + hexdec(substr($ground, $at, 2)) * (100 - $alpha) / 100);

    return sprintf('#%02x%02x%02x', $mix(1), $mix(3), $mix(5));
}

// The panel's --input is a mid grey, dark enough for a 3:1 field border, so maia's bg-input/30
// filled every light field a heavy grey that read as disabled. A light field is a faint tint of
// the card it sits on, and dark mode keeps the style's own fill.
it('fills a light field with a faint tint of the card', function (string $style, string $class) {
    $rule = styleRule($style, $class);
    $fill = array_values(preg_grep('/^bg-input\/\d+$/', $rule) ?: []);
    expect($fill)->toHaveCount(1);

    $tint = styleRulesOver(styleRulesLightToken('input'), (int) substr($fill[0], strlen('bg-input/')), styleRulesLightToken('card'));

    expect(Contrast::ratio($tint, styleRulesLightToken('card')))->toBeLessThan(1.15)
        ->and(Contrast::ratio(styleRulesLightToken('foreground'), $tint))->toBeGreaterThanOrEqual(4.5);
})->with(['maia', 'mira', 'luma'])->with(['cn-input', 'cn-textarea', 'cn-select-trigger', 'cn-input-group', 'cn-native-select']);
