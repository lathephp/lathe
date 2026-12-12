<?php

use Lathe\Field\Field;

// A style is imported into the base layer, and a cell's text colour comes from app.css in the
// components layer, so a cell's tone is handed over in --lathe-cell-tone, which app.css's own
// cell rule reads (the lesson of row tones, RowToneStyleTest).
it('colours a toned cell through the property its own rule reads', function () {
    $app = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');

    foreach (Field::CELL_TONES as $tone) {
        expect($app)->toMatch('/\[data-lathe-table\] td\[data-lathe-cell-tone="'.$tone.'"\] \{\s*--lathe-cell-tone: var\(--[a-z-]+\);\s*\}/');
    }

    expect($app)->toMatch('/\[data-lathe-table\] td\[data-lathe-cell-tone\] \{\s*@apply text-\[var\(--lathe-cell-tone\)\];/')
        ->toMatch('/\[data-lathe-table\] td\[data-lathe-cell-bold\] \{\s*@apply font-semibold;/');
});

// A muted row greys its text, a toned cell included.
it('greys a toned cell in a muted row', function () {
    $app = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');

    expect($app)->toMatch('/\[data-lathe-table\] \.cn-row-tone-muted td\[data-lathe-cell-tone\] \{\s*@apply text-muted-foreground;/');
});
