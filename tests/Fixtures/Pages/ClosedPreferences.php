<?php

namespace Lathe\Tests\Fixtures\Pages;

class ClosedPreferences extends Preferences
{
    public function __construct()
    {
        $this->canSee(fn () => false);
    }
}
