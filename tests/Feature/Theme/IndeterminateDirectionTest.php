<?php

const INDETERMINATE_STYLES = ['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera'];

// Every style declares cn-shimmer-bar itself, not one shared default in app.css: the style
// coverage test already requires each style to define every cn-* class the kit uses, so a
// shared rule would still need a copy per style.
it('moves the indeterminate keyframe with the writing direction', function () {
    $css = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');
    preg_match('/@keyframes lathe-indeterminate \{(.*?)\n  \}/s', $css, $keyframe);

    expect($keyframe[1])->toContain('translateX(calc(var(--lathe-dir, 1) * -100%))')
        ->toContain('translateX(calc(var(--lathe-dir, 1) * 250%))');
});

it('flips the progress indicator sweep under rtl in every style', function (string $style) {
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    expect($css)->toMatch('/\.cn-progress-indicator \{\s*@apply [^;]*rtl:\[--lathe-dir:-1\];/');
})->with(INDETERMINATE_STYLES);

it('draws the shimmer bar as 3px of brand colour in every style', function (string $style) {
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    expect($css)->toMatch('/\.cn-shimmer-bar \{\s*@apply h-\[3px\] \*:bg-brand;/');
})->with(INDETERMINATE_STYLES);
