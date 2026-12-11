<?php

use Illuminate\Support\Facades\Process;

const TOGGLE_GROUP_STYLES = ['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera'];

/** @return list<string> the utilities a style's rule for one cn-* class applies */
function toggleGroupRule(string $style, string $class): array
{
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");

    if (preg_match('/^\s*\.'.preg_quote($class, '/').' \{\s*@apply ([^;}]+)/m', $css, $match) !== 1) {
        return [];
    }

    return preg_split('/\s+/', trim($match[1])) ?: [];
}

/**
 * The contrast of each colour token with the grounds an unselected segment shows, per mode, as
 * scripts/lib/colour.mjs computes it from app.css.
 *
 * @return array<string, array<string, array<string, float>>> mode => token => ground => ratio
 */
function toggleGroupRatios(): array
{
    static $ratios = null;

    $root = dirname(__DIR__, 3);
    $script = <<<'JS'
        const [lib, file] = process.argv.slice(1);
        const { modes, ratio } = await import(lib);
        const { readFileSync } = await import('node:fs');
        const out = {};
        for (const [mode, t] of Object.entries(modes(readFileSync(file, 'utf8')))) {
          out[mode] = {};
          for (const [name, value] of Object.entries(t)) {
            try {
              out[mode][name] = Object.fromEntries(['background', 'card', 'popover', 'muted'].map((ground) => [ground, ratio(value, t[ground])]));
            } catch {}
          }
        }
        process.stdout.write(JSON.stringify(out));
        JS;

    return $ratios ??= json_decode(Process::run(['node', '--input-type=module', '-e', $script, "file://{$root}/scripts/lib/colour.mjs", "{$root}/resources/css/app.css"])->throw()->output(), true);
}

// Base UI's Toggle and the panel's ToggleGroupItem mark the selected segment with data-pressed
// and aria-pressed; nothing sets data-state, so a data-[state=on] fill never shows. An unselected
// segment is see-through on the page, a card or a menu, and muted under the pointer, so the selected
// fill or border must reach 3:1 against each of those (WCAG non-text contrast) in light and dark.
it('sets the selected segment apart at 3:1 in light and dark', function (string $style) {
    $tokens = [];
    foreach ([...toggleGroupRule($style, 'cn-toggle'), ...toggleGroupRule($style, 'cn-toggle-group-item')] as $utility) {
        if (preg_match('/^(?:aria|data)-pressed:(?:bg|border)-([a-z-]+)!?$/', $utility, $match) === 1) {
            $tokens[] = $match[1];
        }
    }

    $weakest = [];
    foreach (toggleGroupRatios() as $mode => $ratios) {
        foreach (['background', 'card', 'popover', 'muted'] as $ground) {
            $weakest["{$mode} on {$ground}"] = max([0, ...array_map(fn (string $token) => $ratios[$token][$ground] ?? 0, $tokens)]);
        }
    }

    expect(array_filter($weakest, fn (float $ratio) => $ratio < 3))->toBe([]);
})->with(TOGGLE_GROUP_STYLES);

// Tab lands on the selected segment, whose fill is primary, and --ring is primary too: a focus border
// or a ring flush with the fill disappears into it, leaving a faint halo. The ring of a focused selected
// segment sits past a gap from its fill, at full strength, and reaches 3:1 on the page in both modes.
it('rings a focused selected segment apart from its fill', function (string $style) {
    $ring = [];
    foreach ([...toggleGroupRule($style, 'cn-toggle'), ...toggleGroupRule($style, 'cn-toggle-group-item')] as $utility) {
        if (preg_match('/^(data-pressed:)?focus-visible:ring-(offset-)?([\w\[\]\/-]+)$/', $utility, $match) === 1) {
            $ring[($match[2] === '' ? 'ring' : 'offset').(is_numeric($match[3][0]) || $match[3][0] === '[' ? '-width' : '-colour')][$match[1] === '' ? 0 : 1] = $match[3];
        }
    }
    $pick = fn (string $key) => $ring[$key][1] ?? $ring[$key][0] ?? null;

    expect((int) $pick('offset-width'))->toBeGreaterThanOrEqual(1)
        ->and($pick('ring-colour'))->not->toContain('/');

    foreach (toggleGroupRatios() as $mode => $ratios) {
        expect($ratios[$pick('ring-colour')]['background'] ?? 0)->toBeGreaterThanOrEqual(3, "{$style} {$mode}");
    }
})->with(TOGGLE_GROUP_STYLES);

// The next segment paints after the focused one, so without a z-index it covers the trailing side
// of the focus ring.
it('raises the focused segment above its neighbours', function (string $style) {
    expect(toggleGroupRule($style, 'cn-toggle-group-item'))->toContain('focus-visible:z-10');
})->with(TOGGLE_GROUP_STYLES);

// Nova's buttons and inputs are rounded-md, so a group's outer corners are rounded-md too.
it('rounds nova group ends as its buttons', function (string $class) {
    $radii = preg_grep('/(^|:|\]:)rounded-([a-z]+-)?(lg|md)!?$/', toggleGroupRule('nova', $class)) ?: [];

    expect($radii)->not->toBeEmpty()
        ->and(preg_grep('/rounded-([a-z]+-)?lg!?$/', $radii))->toBe([]);
})->with(['cn-button-group', 'cn-button-group-orientation-horizontal', 'cn-button-group-orientation-vertical', 'cn-button-group-text', 'cn-toggle', 'cn-toggle-group', 'cn-toggle-group-item', 'cn-input-otp-group', 'cn-input-otp-slot']);

// At 390 px the dashboard's range group is 264 px wide, and its three segments (7 days, 30 days,
// 12 months: 22 characters, set at 14 px by the page's max-md:text-sm) measured 360 px under sera:
// about 181 px of letters, 22 x 1.4 px of tracking-widest (0.1em), six 24 px paddings (px-6) and
// 4 px of borders. Sera's own rule at max-md must bring that to 264 px or less, with 16 px to spare.
it('fits sera range segments in the 264 px group at 390 px', function () {
    $rule = toggleGroupRule('sera', 'cn-toggle-group-item');
    $em = ['tighter' => -0.05, 'tight' => -0.025, 'normal' => 0, 'wide' => 0.025, 'wider' => 0.05, 'widest' => 0.1];
    $tracking = 0.1;
    $padding = 6;

    foreach ($rule as $utility) {
        if (preg_match('/^max-md:tracking-([a-z]+)$/', $utility, $match) === 1) {
            $tracking = $em[$match[1]];
        }
        if (preg_match('/^max-md:group-data-\[spacing=0\]\/toggle-group:px-([\d.]+)$/', $utility, $match) === 1) {
            $padding = (float) $match[1];
        }
    }

    expect(181 + 22 * 14 * $tracking + 6 * 4 * $padding + 4)->toBeLessThanOrEqual(264 - 16);
});
