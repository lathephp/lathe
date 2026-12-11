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
