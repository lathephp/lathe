<?php

const PANEL_RADIUS_STYLES = ['nova', 'vega', 'lyra', 'maia', 'mira', 'luma', 'rhea', 'sera'];

/** The kit part each panel radius variable mirrors. */
const PANEL_RADIUS_PARTS = [
    '--lathe-card-radius' => 'cn-card',
    '--lathe-popover-radius' => 'cn-popover-content',
    '--lathe-control-radius' => 'cn-button',
    '--lathe-badge-radius' => 'cn-badge',
    '--lathe-kbd-radius' => 'cn-kbd',
];

/** The CSS value a whole-box rounded-* utility draws, as a variable the page declares. */
function panelRadiusValue(string $utility): string
{
    $steps = ['none' => '0', 'xs' => '0.125rem', 'full' => 'calc(infinity * 1px)'];
    $step = substr($utility, strlen('rounded-'));

    return match (true) {
        isset($steps[$step]) => $steps[$step],
        str_starts_with($step, '[') => substr($step, 1, -1),
        default => "var(--radius-{$step})",
    };
}

// The panel's own parts (the order cards, the Views popover, the kbd hints) sit beside the
// kit's, so each style says in one place what its card, popover, button (control), badge and kbd
// draw, and app.css reads that instead of a px literal that was right in nova only.
it('mirrors the radius of the kit part each panel variable names', function (string $style, string $variable) {
    $css = (string) file_get_contents(dirname(__DIR__, 3)."/resources/css/styles/style-{$style}.css");
    $class = PANEL_RADIUS_PARTS[$variable];

    expect(preg_match('/^\s*\.'.preg_quote($class, '/').' \{\s*@apply ([^;}]+)/m', $css, $rule))->toBe(1);
    $rounded = array_values(preg_grep('/^rounded-(none|xs|sm|md|lg|xl|[234]xl|full|\[[^\]]+\])$/', preg_split('/\s+/', trim($rule[1])) ?: []) ?: []);
    expect(preg_match('/^\s*'.preg_quote($variable, '/').':\s*([^;]+);/m', $css, $declared))->toBe(1, "style-{$style}.css declares no {$variable}");

    // Sera's card names no radius, so it draws square.
    expect(count($rounded))->toBeLessThanOrEqual(1)
        ->and(trim($declared[1]))->toBe(panelRadiusValue($rounded[0] ?? 'rounded-none'));
})->with(PANEL_RADIUS_STYLES)->with(array_keys(PANEL_RADIUS_PARTS));
