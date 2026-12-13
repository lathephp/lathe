<?php

// It reads the built manifest, so it needs Node and a build.
pest()->group('frontend');

beforeEach(fn () => holdBuildLock());

/**
 * The manifest keys a chunk loads up front: its static imports, and theirs.
 *
 * @param  array<string, array{file: string, imports?: list<string>}>  $manifest
 * @return list<string>
 */
function staticImports(array $manifest, string $key, array $seen = []): array
{
    foreach ($manifest[$key]['imports'] ?? [] as $import) {
        if (! in_array($import, $seen, true)) {
            $seen = staticImports($manifest, $import, [...$seen, $import]);
        }
    }

    return $seen;
}

it('builds the thread as a chunk of its own that a record page loads only when it draws one', function () {
    $manifest = json_decode((string) file_get_contents(builtPanel().'/manifest.json'), true);
    $thread = 'resources/js/relations/Thread.tsx';
    $detail = staticImports($manifest, 'resources/js/pages/Resources/Detail.tsx');

    expect($manifest)->toHaveKey($thread)
        ->and($manifest[$thread]['isDynamicEntry'] ?? false)->toBeTrue()
        ->and($manifest[$thread]['file'])->not->toBe($manifest['resources/js/relations/RelationPanel.tsx']['file'])
        ->and($detail)->not->toContain($thread);
});
