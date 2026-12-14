<?php

namespace Workbench\App\Lathe\Pages;

use Illuminate\Support\Facades\DB;
use Lathe\Field\Field;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Pages\SettingsPage;

/**
 * The shop's name and support address, kept in the settings table for whoever may manage them.
 */
class StoreSettings extends SettingsPage
{
    public function __construct()
    {
        $this->canSeeWhen('manage store settings');
    }

    public function fields(LatheRequest $request): array
    {
        return [
            Field::text('Store name')->required()->maxlength(60),
            Field::email('Support email')->nullable()->rules('email'),
        ];
    }

    public function load(): array
    {
        $saved = DB::table('settings')->pluck('value', 'key');

        return [
            'store_name' => $saved->get('store_name', 'Lathe Store'),
            'support_email' => $saved->get('support_email', 'support@lathephp.com'),
        ];
    }

    public function save(array $values): void
    {
        foreach ($values as $key => $value) {
            DB::table('settings')->upsert([['key' => $key, 'value' => $value]], ['key'], ['value']);
        }
    }
}
