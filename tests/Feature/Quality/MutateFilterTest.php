<?php

use Pest\Mutate\Mutation;
use Pest\Mutate\MutationTest;
use Pest\Mutate\Repositories\TelemetryRepository;
use Pest\Mutate\Support\Configuration\Configuration;
use Pest\Support\Container;
use Symfony\Component\Finder\SplFileInfo;

// composer mutate's Lathe\Field run hands each mutant the tests that cover its line, all in one
// argument, and Linux refuses one argument over 128 KB. patches/ holds the plugin's fallback.
it('starts a mutant whose covering tests overflow one argument, naming their classes instead', function () {
    $file = new SplFileInfo(dirname(__DIR__, 3).'/src/Field/Field.php', 'src/Field', 'src/Field/Field.php');
    $covering = array_map(
        fn (int $test) => 'P\\Tests\\Feature\\Covering'.($test % 40).'Test::__pest_evaluable_it_reads_a_field_through_a_long_name_number_'.$test,
        range(1, 6000),
    );
    $probe = sys_get_temp_dir().'/mutate-filter-'.getmypid().'.php';
    file_put_contents($probe, '<?php echo strlen((string) end($argv)), "\n", substr_count((string) end($argv), "::");');
    Container::getInstance()->get(TelemetryRepository::class)->initialTestSuiteDuration(10);

    $mutant = new MutationTest(new Mutation($file, 'probe', 'probe', 10, 10, '', $file->getRealPath()));

    try {
        $started = $mutant->start(
            [$file->getRealPath() => [10 => $covering]],
            (new ReflectionClass(Configuration::class))->newInstanceWithoutConstructor(),
            [PHP_BINARY, $probe],
        );
        $process = (fn () => $this->process)->call($mutant);
        $process->wait();
    } finally {
        unlink($probe);
    }

    [$length, $classes] = explode("\n", trim($process->getOutput()));

    expect(strlen(implode('|', $covering)))->toBeGreaterThan(512 * 1024)
        ->and($started)->toBeTrue()
        ->and($process->getExitCode())->toBe(0, $process->getErrorOutput())
        ->and((int) $length)->toBeLessThan(128 * 1024)
        ->and((int) $classes)->toBe(40);
});
