<?php

// Every style places a menu item's action and its badge absolute at end-1, so in one item the
// action's ellipsis lay over the count and the Orders badge read ".3.".
it('keeps the sidebar demo badge and action on separate menu items', function () {
    $source = (string) file_get_contents(dirname(__DIR__, 3).'/workbench/resources/js/lathe/pages/subpathDemos.tsx');
    preg_match_all('/<SidebarMenuItem>(.*?)<\/SidebarMenuItem>/s', $source, $items);

    $orders = array_values(array_filter($items[1], fn (string $item) => str_contains($item, "<SidebarMenuButton isActive>{__('Orders')}")));
    $both = array_filter($items[1], fn (string $item) => str_contains($item, '<SidebarMenuAction') && str_contains($item, '<SidebarMenuBadge'));

    expect($orders)->toHaveCount(1)
        ->and($orders[0])->toContain('<SidebarMenuBadge>3</SidebarMenuBadge>')
        ->and($both)->toBe([])
        ->and($source)->toContain('<SidebarMenuAction');
});
