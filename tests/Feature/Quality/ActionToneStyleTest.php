<?php

// A menu item writes data-lathe-action-tone from the action's tone, which the style coverage test
// cannot read, so this one holds app.css to the five tones the server sends.
it('hands each action tone its colour through the property', function (string $tone, string $token) {
    $app = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');

    expect($app)->toMatch('/\[data-lathe-action-tone="'.$tone.'"\] \{\s*--lathe-action-tone: var\(--'.$token.'\);/');
})->with([
    ['success', 'success'],
    ['info', 'info'],
    ['warning', 'warning'],
    ['danger', 'destructive'],
    ['neutral', 'muted-foreground'],
]);

// A style is imported into the base layer, and its menu item paints the item and every child in
// the accent text on focus. The tone's rule, in the components layer, paints both, so it wins
// resting and highlighted.
it('paints a toned menu item and its children from the property', function () {
    $app = (string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css');

    expect($app)->toMatch('/\[data-lathe-action-tone\],\s*\[data-lathe-action-tone\] \* \{\s*@apply text-\[var\(--lathe-action-tone\)\];/');
});
