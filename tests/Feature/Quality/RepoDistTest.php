<?php

use Symfony\Component\Finder\Finder;

// Test files run in parallel processes, and the panel reads the repo's dist/manifest.json on
// every page. A test that builds into the repo's dist/, or names that folder at all, can empty
// it under a page another process renders, so a test that builds the panel uses its own folder.

/**
 * The 1-based lines of $source, a test file in $dir, that name the repo's dist/ folder or run
 * a build in the repo root with no --outDir.
 *
 * @return list<int>
 */
function repoDistLines(string $source, string $dir, string $root): array
{
    $depth = 1;

    while (dirname($dir, $depth) !== $root) {
        if (++$depth > 10) {
            return [];
        }
    }

    $roots = ['dirname\(__DIR__,\s*'.$depth.'\)'];

    if ($depth === 1) {
        $roots[] = 'dirname\(__DIR__\)';
    }

    $rootCall = implode('|', $roots);
    preg_match_all('/(\$\w+)\s*=\s*(?:'.$rootCall.')\s*;/', $source, $variables);
    preg_match_all('/function\s+(\w+)\(\)\s*:\s*string\s*\{\s*return\s+(?:'.$rootCall.')\s*;\s*\}/', $source, $functions);
    $names = array_unique($variables[1]);
    $root = implode('|', [...$roots, ...array_map(fn (string $name) => preg_quote($name, '/').'\b', $names), ...array_map(fn (string $name) => $name.'\(\)', $functions[1])]);
    $interpolated = $names === [] ? [] : ['"[^"\n]*?\{?(?:'.implode('|', array_map(fn (string $name) => preg_quote($name, '/'), $names)).')\}?\/dist\b'];
    $patterns = [
        '/(?:'.$root.')\s*\.\s*[\'"]\/dist\b/',
        ...array_map(fn (string $pattern) => '/'.$pattern.'/', $interpolated),
        '/new\s+Process\(\[((?:(?!--outDir|--filter)[^\]])*\'build\'(?:(?!--outDir|--filter)[^\]])*)\],\s*(?:'.$root.')\s*[,)]/',
    ];
    $lines = [];

    foreach ($patterns as $pattern) {
        preg_match_all($pattern, $source, $matches, PREG_OFFSET_CAPTURE);

        foreach ($matches[0] as [, $offset]) {
            $lines[] = substr_count(substr($source, 0, $offset), "\n") + 1;
        }
    }

    sort($lines);

    return array_values(array_unique($lines));
}

/** @return list<int> */
function repoDistFixture(string $source): array
{
    $root = '/repo';

    return repoDistLines("<?php\n".$source, $root.'/tests/Feature/Build', $root);
}

it('finds a test that names or builds into the repo dist folder', function (string $source, int $line) {
    expect(repoDistFixture($source))->toBe([$line]);
})->with([
    'a build in the repo root' => ["(new Process(['pnpm', 'build'], dirname(__DIR__, 3), timeout: 600))->mustRun();", 2],
    'a build in a root variable' => ["\$root = dirname(__DIR__, 3);\n(new Process(['pnpm', 'build'], \$root, timeout: 600))->mustRun();", 3],
    'the manifest under a root variable' => ["\$root = dirname(__DIR__, 3);\nfile_get_contents(\"{\$root}/dist/manifest.json\");", 3],
    'the folder under a root function' => ["function repo(): string\n{\n    return dirname(__DIR__, 3);\n}\nFile::deleteDirectory(repo().'/dist');", 6],
    'a file under the root call' => ["file_get_contents(dirname(__DIR__, 3).'/dist/'.\$file);", 2],
]);

it('passes a build into its own folder and a dist folder outside the repo root', function (string $source) {
    expect(repoDistFixture($source))->toBe([]);
})->with([
    'a build with an outDir' => ["(new Process(['bash', 'scripts/pnpm.sh', 'exec', 'vite', 'build', '--outDir', \$out, '--emptyOutDir'], dirname(__DIR__, 3), timeout: 600))->mustRun();"],
    'a package build' => ["(new Process(['pnpm', '--filter', '@lathephp/ui', 'build'], dirname(__DIR__, 3), timeout: 600))->mustRun();"],
    'a plugin build in its folder' => ["(new Process(['pnpm', 'build'], heartbeatFolder(), timeout: 300))->mustRun();"],
    'a temp dist folder' => ["\$dist = sys_get_temp_dir().'/size';\nFile::deleteDirectory(\$dist);"],
    'a package dist folder' => ["\$repo = dirname(__DIR__, 3);\n\$dist = \$repo.'/packages/ui/dist';"],
    'a dist folder under a temp dir' => ['file_get_contents("{$dir}/dist/styled.css");'],
    'a folder two levels up' => ["file_get_contents(dirname(__DIR__, 2).'/dist/x.js');"],
]);

it('finds no test that names or builds into the repo dist folder', function () {
    $tests = dirname(__DIR__, 2);
    $root = dirname($tests);
    $offenders = [];

    foreach (Finder::create()->files()->in($tests)->name('*.php')->notPath('Feature/Quality/RepoDistTest.php') as $file) {
        foreach (repoDistLines($file->getContents(), dirname($file->getRealPath()), $root) as $line) {
            $offenders[] = $file->getRelativePathname().':'.$line;
        }
    }

    expect($offenders)->toBe([]);
});
