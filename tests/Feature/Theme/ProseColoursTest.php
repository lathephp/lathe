<?php

// Rendered rich text and the Markdown preview draw with the typography plugin's prose, whose
// colours are a fixed grey palette for a light page: on a dark card its body read at 1.67:1.
// The panel names each of those colours from the theme, so prose follows the mode and the style.
it('names every prose colour from the theme', function () {
    $root = dirname(__DIR__, 3);
    preg_match_all("/'(--tw-prose-(?!invert-)[a-z-]+)'/", (string) file_get_contents("{$root}/node_modules/@tailwindcss/typography/src/styles.js"), $names);
    $names = array_values(array_unique($names[1]));

    preg_match('/:root \.prose \{([^}]*)\}/', (string) file_get_contents("{$root}/resources/css/app.css"), $rule);
    preg_match_all('/(--tw-prose-[a-z-]+):\s*([^;]+);/', $rule[1] ?? '', $set, PREG_SET_ORDER);
    $values = array_column($set, 2, 1);

    expect($names)->toHaveCount(18);

    foreach ($names as $name) {
        expect($values)->toHaveKey($name)
            ->and($values[$name])->toMatch('/^(var\(--[a-z-]+\)|color-mix\(in oklab, var\(--[a-z-]+\) \d+%, transparent\))$/');
    }
});
