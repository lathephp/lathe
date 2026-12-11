<?php

// The gallery's boards are the kit's showcase, so they draw with the kit and core, and keep raw cn-* markup only for held states.
function primitiveBoardsSource(): string
{
    return (string) file_get_contents(dirname(__DIR__, 3).'/workbench/resources/js/lathe/pages/PrimitiveBoards.tsx');
}

it('draws icons with core and holds no inline svg', function () {
    $source = primitiveBoardsSource();

    expect($source)->toMatch("/import \\{[^}]*\\bIcon\\b[^}]*\\} from '@lathephp\\/core'/")
        ->and($source)->not->toContain('<path')
        ->and($source)->not->toContain('<svg');
});

it('builds the input group, chips and panel from kit parts', function () {
    $source = primitiveBoardsSource();

    expect($source)->toMatch("/import \\{[^}]*\\bInputGroup\\b[^}]*\\} from '@lathephp\\/ui\\/input-group'/")
        ->and($source)->toMatch("/import \\{[^}]*\\bComboboxChips\\b[^}]*\\} from '@lathephp\\/ui\\/combobox'/")
        ->and($source)->toMatch("/import \\{[^}]*\\bCard\\b[^}]*\\} from '@lathephp\\/ui'/")
        ->and($source)->not->toContain('rounded-[10px] border border-border bg-card p-6 shadow-sm');
});

// Sera's uppercase tracked buttons are about 157 px wide, and minmax(0,1fr) gave them 128 px
// columns at 1280, so neighbours overlapped. Each state column is at least as wide as its widest
// button; a wider matrix scrolls in a box inside the card, since every style's card clips its
// overflow. A note adds no width, or its sentence would widen the Pending column on one line.
it('sizes the button matrix columns to their buttons and scrolls it inside its card', function () {
    $source = primitiveBoardsSource();
    $board = substr($source, (int) strpos($source, 'function ButtonsBoard()'));
    $board = substr($board, 0, (int) strpos($board, "\nfunction ", 1));

    expect($board)->toMatch('/<div className="[^"]*\boverflow-x-auto\b/')
        ->toContain('grid-cols-[150px_repeat(6,minmax(max-content,1fr))]')
        ->toContain("row.pending === null ? 'w-0 min-w-full'")
        ->not->toContain('minmax(0,1fr)');
});

it('marks every hand-written input group and chip as a visual fixture', function () {
    $lines = explode("\n", primitiveBoardsSource());
    $unmarked = [];

    foreach ($lines as $index => $line) {
        if (! str_contains($line, 'data-slot="input-group"') && ! str_contains($line, 'cn-combobox-chip')) {
            continue;
        }

        $above = implode("\n", array_slice($lines, max(0, $index - 3), min(3, $index)));

        if (! str_contains($above, 'visual fixture, do not copy')) {
            $unmarked[] = $index + 1;
        }
    }

    expect($unmarked)->toBe([]);
});
