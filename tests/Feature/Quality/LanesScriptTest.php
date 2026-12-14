<?php

use Illuminate\Contracts\Process\ProcessResult;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;

/**
 * A repo with lanes.sh and a stand-in Octane lane that only says it ran, with origin/main at its first commit.
 */
function lanesRepo(): string
{
    $root = dirname(__DIR__, 3);
    $repo = sys_get_temp_dir().'/lanes-'.bin2hex(random_bytes(6));

    File::ensureDirectoryExists("{$repo}/scripts");
    File::ensureDirectoryExists("{$repo}/workbench");
    File::ensureDirectoryExists("{$repo}/resources");
    File::copy("{$root}/scripts/lanes.sh", "{$repo}/scripts/lanes.sh");
    File::put("{$repo}/scripts/octane-lane.sh", "echo octane lane ran\n");
    File::put("{$repo}/workbench/app.php", "<?php\n");
    File::put("{$repo}/resources/app.tsx", "export {}\n");
    Process::path($repo)->run('git init -q -b main && git config user.email t@example.test && git config user.name Test && git add -A && git commit -qm "Start" && git update-ref refs/remotes/origin/main HEAD')->throw();

    return $repo;
}

function runChangedOctane(string $repo): ProcessResult
{
    return Process::path($repo)->run(['bash', 'scripts/lanes.sh', 'changed', 'octane']);
}

it('runs the Octane lane when a workbench or Octane test file differs from origin/main', function () {
    $repo = lanesRepo();

    $quiet = runChangedOctane($repo);
    File::put("{$repo}/resources/app.tsx", "export const a = 1\n");
    $frontend = runChangedOctane($repo);
    File::put("{$repo}/workbench/app.php", "<?php // changed\n");
    $workbench = runChangedOctane($repo);

    expect($quiet->exitCode())->toBe(0)
        ->and($quiet->output())->toContain('no workbench or tests/Octane file differs from origin/main')
        ->and($frontend->output())->not->toContain('octane lane ran')
        ->and($workbench->exitCode())->toBe(0, $workbench->errorOutput())
        ->and($workbench->output())->toContain('octane lane ran');

    File::deleteDirectory($repo);
});

it('gives each changed run a database of its own and drops it after', function () {
    $repo = lanesRepo();
    File::ensureDirectoryExists("{$repo}/bin");
    File::ensureDirectoryExists("{$repo}/tests");
    File::put("{$repo}/bin/podman", "#!/usr/bin/env bash\necho \"\$*\" >> {$repo}/podman.log\n");
    File::put("{$repo}/bin/php", "#!/usr/bin/env bash\necho \"pest on \$DB_DATABASE\"\n");
    chmod("{$repo}/bin/podman", 0755);
    chmod("{$repo}/bin/php", 0755);
    File::put("{$repo}/tests/ProbeTest.php", "<?php\n");
    $run = fn () => Process::path($repo)->env(['PATH' => "{$repo}/bin:".getenv('PATH')])->run(['bash', 'scripts/lanes.sh', 'changed', 'pgsql']);

    $first = $run();
    $second = $run();
    preg_match('/pest on (\S+)/', $first->output(), $a);
    preg_match('/pest on (\S+)/', $second->output(), $b);
    $log = File::get("{$repo}/podman.log");

    expect($first->exitCode())->toBe(0, $first->errorOutput())
        ->and($a[1] ?? null)->toStartWith('lathe_test_')
        ->and($b[1] ?? null)->toStartWith('lathe_test_')
        ->and($a[1])->not->toBe($b[1])
        ->and($log)->toContain("create database {$a[1]}")
        ->and($log)->toContain("drop database if exists {$a[1]}")
        ->and($log)->toContain("drop database if exists {$b[1]}");

    File::deleteDirectory($repo);
});

it('runs the scaffold group when a stub, console, or ESLint file differs from origin/main', function () {
    $repo = lanesRepo();
    File::ensureDirectoryExists("{$repo}/bin");
    File::ensureDirectoryExists("{$repo}/stubs");
    File::put("{$repo}/bin/php", "#!/usr/bin/env bash\necho \"php \$*\"\n");
    chmod("{$repo}/bin/php", 0755);
    $run = fn () => Process::path($repo)->env(['PATH' => "{$repo}/bin:".getenv('PATH')])->run(['bash', 'scripts/lanes.sh', 'changed', 'scaffold']);

    $quiet = $run();
    File::put("{$repo}/resources/app.tsx", "export const a = 1\n");
    $frontend = $run();
    File::put("{$repo}/stubs/page-react.stub", "export {}\n");
    $stub = $run();
    File::delete("{$repo}/stubs/page-react.stub");
    File::ensureDirectoryExists("{$repo}/eslint-rules");
    File::put("{$repo}/eslint-rules/rule.js", "export {}\n");
    Process::path($repo)->run('git add -A && git commit -qm "Add a lint rule"')->throw();
    $committed = $run();

    expect($quiet->exitCode())->toBe(0)
        ->and($quiet->output())->toContain('no stub, console or ESLint file differs from origin/main')
        ->and($frontend->output())->not->toContain('--group=scaffold')
        ->and($stub->exitCode())->toBe(0, $stub->errorOutput())
        ->and($stub->output())->toContain('php vendor/bin/pest --group=scaffold')
        ->and($committed->output())->toContain('php vendor/bin/pest --group=scaffold');

    File::deleteDirectory($repo);
});

it('refuses a head whose changed tests have not passed pgsql and mysql', function () {
    $repo = lanesRepo();
    File::ensureDirectoryExists("{$repo}/bin");
    File::ensureDirectoryExists("{$repo}/tests");
    File::put("{$repo}/bin/podman", "#!/usr/bin/env bash\n");
    File::put("{$repo}/bin/php", "#!/usr/bin/env bash\nexit \${PEST_EXIT:-0}\n");
    chmod("{$repo}/bin/podman", 0755);
    chmod("{$repo}/bin/php", 0755);
    File::put("{$repo}/.gitignore", "bin/\n");
    $lanes = fn (string ...$args) => Process::path($repo)->env(['PATH' => "{$repo}/bin:".getenv('PATH')])->run(['bash', 'scripts/lanes.sh', ...$args]);
    $commit = fn (string $message) => Process::path($repo)->run('git add -A && git commit -qm '.escapeshellarg($message))->throw();

    $commit('Ignore the stand-ins');
    $noTests = $lanes('check');
    File::put("{$repo}/tests/ProbeTest.php", "<?php\n");
    $commit('Add a test');
    $neither = $lanes('check');
    Process::path($repo)->env(['PATH' => "{$repo}/bin:".getenv('PATH'), 'PEST_EXIT' => '1'])->run(['bash', 'scripts/lanes.sh', 'changed', 'mysql']);
    $lanes('changed', 'pgsql');
    $redMysql = $lanes('check');
    $lanes('changed', 'mysql');
    $both = $lanes('check');
    File::put("{$repo}/tests/ProbeTest.php", "<?php // changed\n");
    $dirty = $lanes('check');
    $commit('Change the test');
    $moved = $lanes('check');

    expect($noTests->exitCode())->toBe(0, $noTests->errorOutput())
        ->and($neither->exitCode())->toBe(1)
        ->and($neither->errorOutput())->toContain('changed pgsql')
        ->and($neither->errorOutput())->toContain('changed mysql')
        ->and($redMysql->exitCode())->toBe(1)
        ->and($redMysql->errorOutput())->toContain('changed mysql')
        ->and($redMysql->errorOutput())->not->toContain('changed pgsql')
        ->and($both->exitCode())->toBe(0, $both->errorOutput())
        ->and($dirty->exitCode())->toBe(1)
        ->and($moved->exitCode())->toBe(1);

    File::deleteDirectory($repo);
});

it('lists the fixture-backed tests when a workbench Resource differs from origin/main', function () {
    $repo = lanesRepo();
    $tests = "{$repo}/resources/js/__tests__";
    File::ensureDirectoryExists("{$repo}/workbench/app/Lathe/Resources");
    File::ensureDirectoryExists($tests);
    File::put("{$repo}/workbench/app/Lathe/Resources/Orders.php", "<?php\n");
    File::put("{$tests}/support.tsx", "export function indexTable(uriKey) { return uriKey }\n");
    File::put("{$tests}/edit-support.ts", "import { indexTable } from './support';\nexport const table = () => indexTable('customers');\n");
    File::put("{$tests}/cells.test.tsx", "const table = indexTable('orders');\n");
    File::put("{$tests}/edit.test.tsx", "import { table } from './edit-support';\n");
    File::put("{$tests}/menu.test.tsx", "import { renderPage } from './support';\n");
    Process::path($repo)->run('git add -A && git commit -qm "Add the fixtures" && git update-ref refs/remotes/origin/main HEAD')->throw();
    $run = fn () => Process::path($repo)->run(['bash', 'scripts/lanes.sh', 'fixtures']);

    $quiet = $run();
    File::put("{$repo}/workbench/app.php", "<?php // changed\n");
    $elsewhere = $run();
    File::put("{$repo}/workbench/app/Lathe/Resources/Orders.php", "<?php // changed\n");
    $resource = $run();

    expect($quiet->exitCode())->toBe(0, $quiet->errorOutput())
        ->and($quiet->output())->toContain('no workbench Resource or file under src/ differs from origin/main')
        ->and($elsewhere->output())->toContain('no workbench Resource or file under src/ differs from origin/main')
        ->and($resource->exitCode())->toBe(0, $resource->errorOutput())
        ->and(explode("\n", trim($resource->output())))->toBe([
            'tests/Feature/Shell/NavigationTest.php',
            'tests/Feature/Menu/MenuTest.php',
            'tests/Feature/Resources/IndexPayloadSnapshotTest.php',
            'tests/Feature/Testing/KitAssertionsTest.php',
            'tests/Feature/Records/FormTest.php',
            'resources/js/__tests__/cells.test.tsx',
            'resources/js/__tests__/edit.test.tsx',
        ]);

    File::deleteDirectory($repo);
});

it('lists the menu tests for a workbench Resource and the upgrade guide test for lang/en.json', function () {
    $repo = lanesRepo();
    File::ensureDirectoryExists("{$repo}/workbench/app/Lathe/Resources");
    File::ensureDirectoryExists("{$repo}/lang");
    File::put("{$repo}/workbench/app/Lathe/Resources/Products.php", "<?php\n");
    File::put("{$repo}/lang/en.json", "{}\n");
    Process::path($repo)->run('git add -A && git commit -qm "Add the sources" && git update-ref refs/remotes/origin/main HEAD')->throw();
    $run = fn () => Process::path($repo)->run(['bash', 'scripts/lanes.sh', 'fixtures']);

    File::put("{$repo}/lang/en.json", "{\"Spent\": \"Spent\"}\n");
    $strings = $run();
    Process::path($repo)->run('git checkout -q -- lang/en.json')->throw();
    File::put("{$repo}/workbench/app/Lathe/Resources/Products.php", "<?php // changed\n");
    $resource = $run();

    expect($strings->exitCode())->toBe(0, $strings->errorOutput())
        ->and(explode("\n", trim($strings->output())))->toBe(['tests/Feature/Docs/UpgradeGuideTest.php'])
        ->and($resource->exitCode())->toBe(0, $resource->errorOutput())
        ->and(explode("\n", trim($resource->output())))->toContain(
            'tests/Feature/Shell/NavigationTest.php',
            'tests/Feature/Menu/MenuTest.php',
        )
        ->and($resource->output())->not->toContain('UpgradeGuideTest');

    File::deleteDirectory($repo);
});

it('lists the API snapshot and the regression tests when a file under src/ differs from origin/main', function () {
    $repo = lanesRepo();
    File::ensureDirectoryExists("{$repo}/src/Filters");
    File::put("{$repo}/src/Filters/Filter.php", "<?php\n");
    Process::path($repo)->run('git add -A && git commit -qm "Add the source" && git update-ref refs/remotes/origin/main HEAD')->throw();
    $run = fn () => Process::path($repo)->run(['bash', 'scripts/lanes.sh', 'fixtures']);

    $quiet = $run();
    File::put("{$repo}/src/Filters/Filter.php", "<?php // changed\n");
    $changed = $run();
    File::put("{$repo}/src/Filters/RuleFilter.php", "<?php\n");
    Process::path($repo)->run('git checkout -q -- src/Filters/Filter.php')->throw();
    $untracked = $run();

    expect($quiet->exitCode())->toBe(0, $quiet->errorOutput())
        ->and($quiet->output())->toContain('no workbench Resource or file under src/ differs from origin/main')
        ->and($changed->exitCode())->toBe(0, $changed->errorOutput())
        ->and(explode("\n", trim($changed->output())))->toBe([
            'tests/Feature/Quality/ApiCheckTest.php',
            'tests/Feature/Regression',
        ])
        ->and(explode("\n", trim($untracked->output())))->toBe([
            'tests/Feature/Quality/ApiCheckTest.php',
            'tests/Feature/Regression',
        ]);

    File::deleteDirectory($repo);
});
