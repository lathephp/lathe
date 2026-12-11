<?php

namespace Lathe\Resources;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Log;
use LogicException;

/**
 * The tone a Resource's rowTone() gives a record's row: one of the five every style draws,
 * the names a badge uses.
 */
class RowTone
{
    public const array TONES = ['success', 'warning', 'danger', 'info', 'muted'];

    /**
     * The record's tone, or null for none. A tone no style draws throws in debug; otherwise the
     * row draws with no tone and the tone is logged.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $class
     */
    public static function of(string $class, Resource $resource, Model $model): ?string
    {
        $closure = $resource->definition()->getRowTone();
        $tone = $closure === null ? null : $closure($model);

        if ($tone === null || in_array($tone, self::TONES, true)) {
            return $tone;
        }

        $message = sprintf('%s rowTone() returned %s; a row tone is one of %s.', $class, json_encode($tone), implode(', ', self::TONES));

        if (config('app.debug') === true) {
            throw new LogicException($message);
        }

        Log::warning($message);

        return null;
    }
}
