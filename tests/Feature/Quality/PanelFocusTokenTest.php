<?php

use Symfony\Component\Finder\Finder;

// Panel code draws keyboard focus in one token, ring-focus, which check-contrast holds at 3:1
// on the background and the card. The kit's components and the styles keep their own ring-ring.
it('names the focus token, not the ring token, in panel code', function () {
    $root = dirname(__DIR__, 3);
    $files = [...Finder::create()->files()->in("{$root}/resources/js")->name(['*.ts', '*.tsx'])->notPath('#(^|/)(components/ui|__tests__)/#')];
    $files[] = new SplFileInfo("{$root}/resources/css/app.css");
    $found = [];

    foreach ($files as $file) {
        foreach (explode("\n", (string) file_get_contents($file->getPathname())) as $number => $line) {
            if (preg_match('/(?<![\w-])(?:[\w\[\]=&-]+:)*ring-ring\b/', $line, $match) === 1) {
                $found[] = $file->getFilename().':'.($number + 1).' '.$match[0];
            }
        }
    }

    expect(count($files))->toBeGreaterThan(100)
        ->and($found)->toBe([]);
});
