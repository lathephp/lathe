<?php

use Lathe\Resources\RowTone;

// The row writes cn-row-tone-${tone} from a template, which the style coverage test cannot read,
// so this one holds every style to the five tones the server sends.
it('draws each row tone in the style', function (string $style) {
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    $missing = array_values(array_filter(RowTone::TONES, fn (string $tone) => ! str_contains($css, ".cn-row-tone-{$tone} {")));

    expect($missing)->toBe([]);
})->with(['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera']);

// A style is imported into the base layer, and app.css gives the table's body rows their card
// ground in the components layer, which wins over any background a style sets. So a tint is
// handed over in --lathe-row-tone, which the row's own background reads.
it('tints a row through the property the table row reads', function (string $style) {
    $root = dirname(__DIR__, 3);
    $css = (string) file_get_contents("{$root}/resources/css/styles/style-{$style}.css");
    $app = (string) file_get_contents("{$root}/resources/css/app.css");

    preg_match_all('/\.cn-row-tone-(success|warning|danger|info) \{([^}]*)\}/', $css, $rules, PREG_SET_ORDER);

    expect($rules)->toHaveCount(4);

    foreach ($rules as [, $tone, $body]) {
        expect($body)->toContain('--lathe-row-tone:')->toContain('--lathe-row-tone-edge:')->not->toMatch('/(^|\s)bg-|background/');
    }

    expect($app)->toMatch('/\[data-lathe-table\] tbody tr \{\s*@apply bg-\[var\(--lathe-row-tone,var\(--card\)\)\];/');
})->with(['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera']);

// A related record's link holds the text colour with !important, so a muted row greys it too.
it('greys the related record link of a muted row', function () {
    $app = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');

    expect($app)->toMatch('/\[data-lathe-table\] \.cn-row-tone-muted a\[data-related\] \{\s*@apply text-muted-foreground!;/');
});

// A tinted tone marks its row's start edge too, so it still shows on a ticked or striped row,
// and a phone card takes the same ground and edge as its row.
it('draws the tone edge on the first cell and the tone on a phone card', function () {
    $app = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');

    expect($app)->toContain('[data-lathe-table] tbody tr > td:first-child::before')
        ->toContain('var(--lathe-row-tone-edge')
        ->toMatch('/\.lathe-cards a \{\s*@apply [^;]*bg-\[var\(--lathe-row-tone,var\(--card\)\)\]/')
        ->toContain('.lathe-cards .cn-row-tone-muted');
});
