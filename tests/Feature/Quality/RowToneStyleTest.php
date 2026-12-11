<?php

use Lathe\Resources\RowTone;

// The row writes cn-row-tone-${tone} from a template, which the style coverage test cannot read,
// so this one holds every style to the five tones the server sends.
it('draws each row tone in the style', function (string $style) {
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    $missing = array_values(array_filter(RowTone::TONES, fn (string $tone) => ! str_contains($css, ".cn-row-tone-{$tone} {")));

    expect($missing)->toBe([]);
})->with(['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera']);
