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
        ->toContain('grid-cols-[150px_repeat(3,minmax(max-content,1fr))]')
        ->toContain("row.pending === null ? 'w-0 min-w-full'")
        ->not->toContain('minmax(0,1fr)');
});

// Measured in sera at 1280 (shot of the gallery): the card is 969 px wide, p-6 leaves 921 px. A
// sera button is 157 px (CREATE ORDER, DELETE ORDER: 12 px semibold uppercase, tracking-widest,
// px-6) and the widest, VIEW ALL ORDERS, is 182 px with its focus ring. Six such columns need
// 150 label + 5 x 182 + 157 + 6 x 12 gap = 1289 px, so the matrix is two blocks of three states:
// 150 label + 3 x 182 + 3 x 12 gap = 732 px, which fits with 189 px to spare.
it('fits every button state column whole in sera at 1280', function () {
    $source = primitiveBoardsSource();
    $board = substr($source, (int) strpos($source, 'function ButtonsBoard()'));
    $board = substr($board, 0, (int) strpos($board, "\nfunction ", 1));

    preg_match('/grid-cols-\[(\d+)px_repeat\((\d+),minmax\(max-content,1fr\)\)\][^"]*gap-x-(\d+)/', $board, $grid);
    [, $label, $columns, $gap] = array_map('intval', $grid);
    $width = $label + $columns * 182 + $columns * $gap * 4;

    expect($columns * 2)->toBe(6)
        ->and($width)->toBeLessThanOrEqual(921);

    foreach (['Rest', 'Hover', 'Pressed', 'Keyboard focus', 'Disabled', 'Pending'] as $state) {
        expect($board)->toContain("__('$state')");
    }
});

it('draws the Segmented card with the kit ToggleGroup, not Tabs', function () {
    $source = primitiveBoardsSource();
    $card = substr($source, (int) strpos($source, "title={__('Segmented')}"));
    $card = substr($card, 0, (int) strpos($card, '</Panel>'));

    expect($source)->toMatch("/import \\{[^}]*\\bToggleGroupItem\\b[^}]*\\} from '@lathephp\\/ui\\/toggle-group'/")
        ->and($card)->toContain('<ToggleGroup')
        ->and($card)->toContain("aria-label={__('Range')}")
        ->and($card)->toContain("aria-label={__('Theme')}")
        ->and($card)->not->toContain('<Tabs');
});

// In sera a third of the board is a 307 px card: the joined range group needs 344 px at its default
// size and about 300 px small, and the dialog footer's Keep order and Delete order need 322 px. The
// Segmented card takes the board's whole row, and the In place button rows wrap.
it('keeps the Segmented and In place demos whole inside their cards in sera', function () {
    $source = primitiveBoardsSource();
    $inPlace = substr($source, (int) strpos($source, "title={__('In place')}"));
    $inPlace = substr($inPlace, 0, (int) strpos($inPlace, '</Panel>'));

    expect($source)->toMatch("/<Panel title=\\{__\\('Segmented'\\)\\} className=\"[^\"]*\\bcol-span-full\\b/")
        ->and(substr_count($inPlace, 'flex flex-wrap justify-end gap-2'))->toBe(2);
});

it('draws the Filter count as a Badge, not a hand-drawn round pill', function () {
    $source = primitiveBoardsSource();
    $filter = substr($source, (int) strpos($source, "{__('Filter')}"));
    $filter = substr($filter, 0, (int) strpos($filter, '</Button>'));

    expect($filter)->toContain('<Badge')
        ->and($source)->not->toMatch('/rounded-full[^"]*tabular-nums|tabular-nums[^"]*rounded-full/');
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
