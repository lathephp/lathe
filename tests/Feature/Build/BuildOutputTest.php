<?php

use Symfony\Component\Process\Process;

// These tests run pnpm build, so they need Node.
pest()->group('frontend');

beforeEach(fn () => holdBuildLock());

// The import map maps these specifiers to the files the manifest lists under "lathe-vendor:{specifier}".
const BUILD_OUTPUT_EXTERNALS = [
    'react',
    'react/jsx-runtime',
    'react/compiler-runtime',
    'react-dom',
    'react-dom/client',
    '@lathephp/core',
    '@lathephp/ui',
];

function buildOutputRepo(): string
{
    return dirname(__DIR__, 3);
}

/** The folder this process builds the panel into, never the repo's dist/ that other tests read. */
function buildOutputDist(): string
{
    static $path = null;

    if ($path === null) {
        $path = sys_get_temp_dir().'/lathe-build-output-'.bin2hex(random_bytes(4));
        register_shutdown_function(fn () => (new Process(['rm', '-rf', $path]))->run());
    }

    return $path;
}

function buildOutputRun(): void
{
    buildPanelInto(buildOutputDist());
}

/** @return array<string, string> sha256 of every file under the build, keyed by its path */
function buildOutputTree(): array
{
    $dist = buildOutputDist();
    $tree = [];
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dist, FilesystemIterator::SKIP_DOTS));

    foreach ($files as $file) {
        $tree[substr($file->getPathname(), strlen($dist) + 1)] = hash_file('sha256', $file->getPathname());
    }

    ksort($tree);

    return $tree;
}

/** @return array{first: array<string, string>, second: array<string, string>} */
function buildOutputTwice(bool $again = false): array
{
    static $trees = null;

    if ($trees === null || $again) {
        buildOutputRun();
        $first = buildOutputTree();
        // The first build's files, so a mismatch can show what changed.
        (new Process(['rm', '-rf', buildOutputFirstCopy()]))->mustRun();
        (new Process(['cp', '-R', buildOutputDist(), buildOutputFirstCopy()]))->mustRun();
        buildOutputRun();
        $trees = ['first' => $first, 'second' => buildOutputTree()];
    }

    return $trees;
}

function buildOutputFirstCopy(): string
{
    static $path = null;

    if ($path === null) {
        $path = sys_get_temp_dir().'/lathe-first-build-'.bin2hex(random_bytes(4));
        register_shutdown_function(fn () => (new Process(['rm', '-rf', $path]))->run());
    }

    return $path;
}

/**
 * The parts that differ between the two builds' copies of each changed file; minified CSS
 * and JS split at ; and } to make lines. A file in both builds pairs with itself, and one
 * only the first build wrote pairs by the name before the content hash with one only the
 * second wrote, since several chunks can share that name.
 *
 * @param  array<string, string>  $first
 * @param  array<string, string>  $second
 */
function buildOutputDifference(array $first, array $second): string
{
    $stem = fn (string $path) => (string) preg_replace('/-[0-9a-z]{8}(\.\w+)$/', '$1', $path);
    $seconds = [];

    foreach (array_keys(array_diff_key($second, $first)) as $path) {
        $seconds[$stem($path)] = $path;
    }

    $report = [];

    foreach ($first as $path => $hash) {
        $other = isset($second[$path]) ? $path : ($seconds[$stem($path)] ?? null);

        if ($other === null || $second[$other] === $hash || $path === 'manifest.json') {
            continue;
        }

        $split = fn (string $text) => preg_split('/(?<=[;}])/', $text) ?: [];
        $before = $split((string) file_get_contents(buildOutputFirstCopy().'/'.$path));
        $after = $split(buildOutputFile($other));
        $report[] = "{$path} -> {$other}:\n- ".implode("\n- ", array_slice(array_diff($before, $after), 0, 10))."\n+ ".implode("\n+ ", array_slice(array_diff($after, $before), 0, 10));
    }

    return implode("\n", $report);
}

/** @return array<string, array{file: string, isEntry?: bool, css?: list<string>, imports?: list<string>, dynamicImports?: list<string>}> */
function buildOutputManifest(): array
{
    buildOutputTwice();

    return json_decode((string) file_get_contents(buildOutputDist().'/manifest.json'), true, flags: JSON_THROW_ON_ERROR);
}

function buildOutputFile(string $path): string
{
    return (string) file_get_contents(buildOutputDist().'/'.$path);
}

it('builds byte-identical output from one source', function () {
    $trees = buildOutputTwice();

    // lightningcss sometimes drops a duplicate CSS rule in one process and not another
    // (lightningcss#1235), so a differing pair is built once more before failing.
    if ($trees['second'] !== $trees['first']) {
        $trees = buildOutputTwice(again: true);
    }

    expect($trees['first'])->not->toBeEmpty()
        ->and($trees['first'])->toHaveKey('manifest.json')
        ->and($trees['second'])->toBe($trees['first'], buildOutputDifference($trees['first'], $trees['second']));
});

it('puts no timestamp in any built file name', function () {
    $names = array_keys(buildOutputTwice()['first']);

    expect(preg_grep('/\d{10}|20\d{2}[-_]?\d{2}[-_]?\d{2}/', $names))->toBe([]);
});

it('writes every file the manifest lists', function () {
    $missing = [];

    foreach (buildOutputManifest() as $chunk) {
        foreach ([$chunk['file'], ...($chunk['css'] ?? [])] as $file) {
            if (! is_file(buildOutputDist().'/'.$file)) {
                $missing[] = $file;
            }
        }
    }

    expect($missing)->toBe([]);
});

it('names the entry file with its content hash', function () {
    $entry = buildOutputManifest()['resources/js/app.tsx'];

    expect($entry['isEntry'] ?? false)->toBeTrue()
        ->and($entry['file'])->toMatch('#^assets/app-[a-z0-9]{8}\.js$#');
});

it('keeps a class used only inside the ui package in the stylesheet', function () {
    $css = buildOutputManifest()['resources/js/app.tsx']['css'] ?? [];

    expect($css)->toHaveCount(1)
        ->and(substr_count(buildOutputFile($css[0]), 'lathe-probe-class'))->toBe(1);
});

function buildOutputPanelCss(): string
{
    return buildOutputFile(buildOutputManifest()['resources/js/app.tsx']['css'][0] ?? '');
}

// The kit marks a chevron or a panel icon that points along the line with cn-rtl-flip.
it('turns a cn-rtl-flip icon round under right to left', function () {
    preg_match_all('/(?:^|[{}])\s*(\.cn-rtl-flip[^{}]*)\{([^{}]*)\}/m', buildOutputPanelCss(), $rules, PREG_SET_ORDER);

    $flips = array_filter($rules, fn (array $rule) => str_contains($rule[1], 'rtl') && str_contains($rule[2], 'rotate'));

    expect($flips)->not->toBeEmpty();
});

it("keeps no look rule of the panel's own button variants and sizes", function () {
    expect(buildOutputPanelCss())->not->toMatch('/\.lathe-button-(default|outline|ghost|destructive|size-)/');
});

// The style's cn-button sits in the base layer, so any look in the components layer would beat it.
it('leaves the look of a panel button to the style', function () {
    preg_match_all('/(?:^|[{}])\s*(\.lathe-button(?![\w-])[^{}]*)\{([^{}]*)\}/m', buildOutputPanelCss(), $rules, PREG_SET_ORDER);

    expect($rules)->not->toBeEmpty();

    foreach ($rules as [, $selector, $body]) {
        expect($body)->not->toMatch('/(?:^|;)\s*(border-radius|box-shadow|height|padding[\w-]*|background-color|--tw-ring-shadow)\s*:/', $selector);
    }
});

it('leaves the look of a panel input to the style', function () {
    preg_match_all('/(?:^|[{}])\s*(\.lathe-input(?![\w-])[^{}]*)\{([^{}]*)\}/m', buildOutputPanelCss(), $rules, PREG_SET_ORDER);

    expect($rules)->not->toBeEmpty();

    foreach ($rules as [, $selector, $body]) {
        expect($body)->not->toMatch('/(?:^|;)\s*(border[\w-]*|height|--tw-ring-shadow)\s*:/', $selector);
    }
});

// The style's cn-card sits in the base layer, so a card look in the components layer would beat it.
it('leaves the look of a panel card to the style', function () {
    preg_match_all('/(?:^|[{}])\s*([^{}]*(?:\[data-lathe-card\]|\.lathe-card(?![\w-]))[^{}]*)\{([^{}]*)\}/m', buildOutputPanelCss(), $rules, PREG_SET_ORDER);

    expect($rules)->not->toBeEmpty();

    foreach ($rules as [, $selector, $body]) {
        expect($body)->not->toMatch('/(?:^|;)\s*(border-radius|box-shadow|border-color)\s*:/', $selector)
            ->and($body)->not->toContain('!important');
    }
});

/**
 * The files each chunk loads before it runs: its static imports, and the app entry's, since
 * every lazy import runs after the app has loaded.
 *
 * @return array<string, list<string>> by chunk file
 */
function buildOutputLoadedBefore(): array
{
    $manifest = buildOutputManifest();
    $byKey = array_map(fn (array $chunk) => $chunk['file'], $manifest);
    $closure = function (string $key, array &$seen) use (&$closure, $manifest, $byKey): void {
        if (isset($seen[$byKey[$key] ?? $key]) || ! isset($manifest[$key])) {
            return;
        }

        $seen[$byKey[$key]] = true;

        foreach ($manifest[$key]['imports'] ?? [] as $import) {
            $closure($import, $seen);
        }
    };
    $app = [];
    $closure('resources/js/app.tsx', $app);
    $loaded = [];

    foreach (array_keys($manifest) as $key) {
        $seen = $app;
        $closure($key, $seen);
        $loaded[$byKey[$key]] = array_keys($seen);
    }

    return $loaded;
}

// A lazy import's preload list is first-load JavaScript; a chunk already loaded needs no preload.
it('preloads no chunk a lazy import finds already loaded', function () {
    $checked = 0;

    foreach (buildOutputLoadedBefore() as $file => $loaded) {
        if (! str_ends_with($file, '.js') || ! preg_match('/\.f=\[([^\]]*)\]/', buildOutputFile($file), $list)) {
            continue;
        }

        $listed = array_map(fn (string $name) => 'assets/'.ltrim(trim($name, '"'), './'), array_filter(explode(',', $list[1])));
        // The chunk a lazy import loads is listed first, and is never one already loaded.
        expect(array_values(array_intersect($listed, array_diff($loaded, [$file]))))->toBe([], $file);
        $checked++;
    }

    expect($checked)->toBeGreaterThan(5);
});

it('emits each import map specifier as its own entry file', function () {
    $manifest = buildOutputManifest();
    $files = [];

    foreach (BUILD_OUTPUT_EXTERNALS as $specifier) {
        $chunk = $manifest['lathe-vendor:'.$specifier] ?? null;

        expect($chunk)->not->toBeNull("manifest has no entry for {$specifier}")
            ->and($chunk['isEntry'] ?? false)->toBeTrue();

        $files[] = $chunk['file'];
    }

    expect(array_unique($files))->toHaveCount(count(BUILD_OUTPUT_EXTERNALS));
});

it('leaves react and the lathe packages as bare imports in the panel code', function () {
    $manifest = buildOutputManifest();
    $entry = $manifest['resources/js/app.tsx'];
    $panel = buildOutputFile($entry['file']);
    $pages = implode("\n", array_map(fn (string $key) => buildOutputFile($manifest[$key]['file']), $entry['dynamicImports'] ?? []));

    expect($entry['dynamicImports'] ?? [])->not->toBeEmpty()
        ->and($panel)->toContain('from"react-dom/client"')
        ->and($panel.$pages)->toContain('from"react/jsx-runtime"')
        ->and($pages)->toContain('from"react/compiler-runtime"')
        ->and($pages)->toContain('from"@lathephp/ui"')
        ->and($panel.$pages)->not->toContain('react.dev/errors');
});

it('leaves no CommonJS require of an import map specifier in any chunk', function () {
    buildOutputRun();
    $calls = [];

    foreach (array_keys(buildOutputTree()) as $path) {
        // A require() of an external throws "Calling `require` for react" in the browser.
        if (str_ends_with($path, '.js') && preg_match('/\(\s*[`"\'](react|react-dom|react\/jsx-runtime|react-dom\/client)[`"\']\s*\)/', buildOutputFile($path), $match) === 1) {
            $calls[] = "{$path}: {$match[0]}";
        }
    }

    expect($calls)->toBe([]);
});

it('ignores dist in git', function () {
    // The pattern /dist/ matches a folder, and the trailing slash names dist as one whether or not
    // it exists. A release commit tracks dist, so --no-index asks the ignore rules alone.
    $process = new Process(['git', 'check-ignore', '--no-index', 'dist/'], buildOutputRepo());
    $process->run();

    expect(trim($process->getOutput()))->toBe('dist/');
});

it('changes the entry hash when one source character changes', function () {
    $before = buildOutputManifest()['resources/js/app.tsx']['file'];
    $page = buildOutputRepo().'/resources/js/pages/Welcome.tsx';
    $source = (string) file_get_contents($page);

    expect($source)->toContain('<main>');

    try {
        file_put_contents($page, str_replace('<main>', '<main id="hash-probe">', $source));
        buildOutputRun();
        $after = json_decode(buildOutputFile('manifest.json'), true)['resources/js/app.tsx']['file'];
    } finally {
        file_put_contents($page, $source);
        buildOutputRun();
    }

    expect($after)->not->toBe($before);
});

// The style's cn-badge sits in the base layer, so a height, radius or colour of the panel's own would beat it.
it('leaves the look of a panel badge to the style', function () {
    // Whole class names only: a utility such as rounded-(--lathe-badge-radius) names the style's badge radius, not a badge.
    preg_match_all('/(?:^|[{}])\s*([^{}]*\.(?:lathe-badge|lathe-nav-badge|lathe-tab-count)(?![\w-])[^{}]*)\{([^{}]*)\}/m', buildOutputPanelCss(), $rules, PREG_SET_ORDER);

    expect($rules)->not->toBeEmpty();

    foreach ($rules as [, $selector, $body]) {
        expect($body)->not->toMatch('/(?:^|;)\s*(border-radius|height|background-color)\s*:/', $selector);
    }
});
