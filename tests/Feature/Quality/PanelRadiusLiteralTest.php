<?php

use Symfony\Component\Finder\Finder;

/** @return list<string> each rounded-[<n>px] in the given panel files, as file:line utility */
function panelRadiusLiterals(iterable $files): array
{
    $found = [];

    foreach ($files as $path => $contents) {
        foreach (explode("\n", $contents) as $number => $line) {
            if (preg_match_all('/(?<![\w-])(?:[\w-]+:)*rounded(?:-[a-z]{1,2})?-\[\d+(?:\.\d+)?px\]/', $line, $matches) > 0) {
                foreach ($matches[0] as $utility) {
                    $found[] = "{$path}:".($number + 1)." {$utility}";
                }
            }
        }
    }

    return $found;
}

// A px radius in the panel was right in nova only: lyra and sera drew it round, and the
// rounder styles square. Panel code reads the style's radius instead, through the
// --lathe-*-radius variables each style declares. The kit's first-paint copies in
// components/ui carry the kit's own classes and are left out.
it('writes no px radius in panel code', function () {
    $root = dirname(__DIR__, 3);
    $files = ['resources/css/app.css' => (string) file_get_contents("{$root}/resources/css/app.css")];

    foreach (Finder::create()->files()->in("{$root}/resources/js")->name(['*.ts', '*.tsx'])->notPath('#(^|/)(__tests__|components/ui)/#') as $file) {
        $files['resources/js/'.$file->getRelativePathname()] = $file->getContents();
    }

    expect(panelRadiusLiterals($files))->toBe([]);
});

it('finds a px radius however it is written', function (string $line) {
    expect(panelRadiusLiterals(['a.tsx' => $line]))->toHaveCount(1);
})->with([
    "className='rounded-[10px] border'",
    '@apply flex rounded-[4px];',
    "'max-md:rounded-[10px] bg-muted'",
    "'rounded-t-[6px]'",
    "'rounded-se-[2.5px]'",
]);

it('leaves a radius from the style alone', function (string $line) {
    expect(panelRadiusLiterals(['a.tsx' => $line]))->toBe([]);
})->with([
    "className='rounded-(--lathe-card-radius)'",
    "'rounded-[min(var(--radius-4xl),24px)]'",
    "'rounded-md'",
]);

/** The panel files whose own parts read the style's radius, checked whole. */
const PANEL_RADIUS_STEP_FILES = [
    'resources/js/fields/relation/HasOneForm.tsx',
    'resources/js/fields/repeater/RepeaterFields.tsx',
    'resources/js/fields/rich/CodeEditor.tsx',
    'resources/js/fields/rich/MarkdownEditor.tsx',
    'resources/js/fields/rich/TiptapEditor.tsx',
    'resources/js/index/board/Board.tsx',
    'resources/js/widgets/ValueCard.tsx',
    'workbench/resources/js/lathe/pages/PrimitiveBoards.tsx',
    'workbench/resources/js/lathe/pages/UiGallery.tsx',
    'workbench/resources/js/lathe/pages/subpathDemos.tsx',
];

/** The app.css rules whose radius is the style's, by selector. */
const PANEL_RADIUS_STEP_RULES = [
    '.lathe-topbar-search',
    '.lathe-crumbs a',
    '.lathe-sidebar-mark',
    '.lathe-nav-heading > button',
    '.lathe-nav-item',
    '.lathe-user-trigger',
    '.lathe-pager',
    '.lathe-pager > [data-step]',
    '.lathe-tab',
    '.lathe-selection > button',
    '.lathe-sort',
    '.lathe-index-split > .lathe-preview',
    '[data-lathe-modal]::before',
];

/** A round part that stays round in every style, as file => the markup that draws it => why. */
const PANEL_RADIUS_STEP_ALLOWED = [
    'workbench/resources/js/lathe/pages/PrimitiveBoards.tsx' => [
        'size-2 flex-none rounded-full' => 'a status dot in the select demo',
        'size-1.5 rounded-full' => 'the dot inside a status badge',
        'size-2 rounded-full bg-brand' => 'the unread dot on the bell',
        'rounded-full bg-primary px-1' => "the filter button's count pill, drawn with the panel's count pills",
    ],
];

/** @return list<string> each fixed Tailwind radius in the given sources, as file utility */
function panelRadiusSteps(iterable $files, array $allowed = []): array
{
    $found = [];

    foreach ($files as $path => $contents) {
        foreach (explode("\n", $contents) as $number => $line) {
            preg_match_all('/(?<![\w-])(?:[^\s\'"`]+:)?rounded(?:-[a-z]{1,2})?(?:-(?:xs|sm|md|lg|xl|[234]xl|full|\[[^\]]+\]|\((?!--lathe-[a-z]+-radius\))[^)]*\)))?(?![\w(-])/', $line, $matches);

            foreach ($matches[0] as $utility) {
                $reasons = array_filter($allowed[$path] ?? [], fn (string $reason, string $markup) => str_contains($line, $markup), ARRAY_FILTER_USE_BOTH);

                if ($reasons === []) {
                    $found[] = "{$path}:".($number + 1)." {$utility}";
                }
            }
        }
    }

    return $found;
}

/** @return array<string, string> the @apply list of each named rule in a stylesheet, keyed by selector and position */
function panelRadiusRules(string $css, array $selectors): array
{
    $css = (string) preg_replace('#/\*.*?\*/#s', '', $css);
    preg_match_all('/([^{}]+)\{([^{}]*)\}/', $css, $rules, PREG_SET_ORDER);
    $found = [];

    foreach ($rules as $index => [, $selector, $body]) {
        $selector = (string) preg_replace('/\s+/', ' ', trim($selector));

        if (in_array($selector, $selectors, true)) {
            $found["resources/css/app.css {$selector} #{$index}"] = $body;
        }
    }

    return $found;
}

// Sera keeps the theme's radius, so a rounded-md in the panel's own parts drew 6 px beside its
// square kit parts, and the rounder styles drew it smaller than their own. These parts read the
// style's --lathe-*-radius instead; only avatars and dots stay round everywhere.
it('draws no fixed Tailwind radius in the panel files that follow the style', function () {
    $root = dirname(__DIR__, 3);
    $files = [];

    foreach (PANEL_RADIUS_STEP_FILES as $path) {
        $files[$path] = (string) file_get_contents("{$root}/{$path}");
    }

    expect(panelRadiusSteps($files, PANEL_RADIUS_STEP_ALLOWED))->toBe([]);
});

it('draws no fixed Tailwind radius in the app.css rules that follow the style', function () {
    $rules = panelRadiusRules((string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css'), PANEL_RADIUS_STEP_RULES);

    expect(panelRadiusSteps($rules))->toBe([]);
});

it('finds a fixed radius however it is written', function (string $line) {
    expect(panelRadiusSteps(['a.tsx' => $line]))->toHaveCount(1);
})->with([
    "className='rounded-md border'",
    '@apply flex rounded;',
    "'max-md:rounded-md px-2'",
    "'rounded-t-2xl'",
    "'md:rounded-full'",
    "'h-5 rounded-[6px]!'",
    "'rounded-(--radius-md)'",
    "'rounded-e-(--radius-lg)'",
]);

it('leaves the style radius and a square alone', function (string $line) {
    expect(panelRadiusSteps(['a.tsx' => $line]))->toBe([]);
})->with([
    "className='rounded-(--lathe-card-radius)'",
    "'rounded-e-(--lathe-kbd-radius)'",
    "'rounded-none'",
    "'rounded-b-none'",
]);

it('finds the rules it checks in app.css', function () {
    $rules = panelRadiusRules((string) file_get_contents(dirname(__DIR__, 3).'/resources/css/app.css'), PANEL_RADIUS_STEP_RULES);
    $selectors = array_values(array_unique(array_map(fn (string $key) => explode(' #', substr($key, strlen('resources/css/app.css ')))[0], array_keys($rules))));

    expect($selectors)->toEqualCanonicalizing(PANEL_RADIUS_STEP_RULES);
});
