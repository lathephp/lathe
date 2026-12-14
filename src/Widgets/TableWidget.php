<?php

namespace Lathe\Widgets;

use Illuminate\Validation\ValidationException;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use LogicException;
use Stringable;

/**
 * A card with rows of tabular data. The card sends at most 100 rows.
 */
abstract class TableWidget extends Widget
{
    public const int MAX_ROWS = 100;

    protected ?string $component = 'table-widget';

    protected string $height = 'dynamic';

    protected ?string $emptyText = null;

    /**
     * A column may be `sortable` (the card sorts by it on a click, and rows() reads sortKey()), carry a
     * `summary` of 'sum' (the card totals the numbers it sends in a footer), and set a number's
     * `prefix`, `suffix` and `format` as a value card does.
     *
     * @return list<array{key: string, label: string, align?: 'left'|'center'|'right', sortable?: bool, summary?: string, prefix?: string, suffix?: string, format?: string}>
     */
    abstract public function columns(): array;

    /**
     * @return list<array<string, mixed>|MetricTableRow>
     */
    abstract public function rows(LatheRequest $request): array;

    public function emptyText(string|Stringable $text): static
    {
        $this->emptyText = (string) $text;

        return $this;
    }

    /**
     * The key of the sortable column the card is sorted by, null when it is not.
     *
     * @throws ValidationException when the key names no sortable column
     */
    protected function sortKey(LatheRequest $request): ?string
    {
        $key = $request->query('sort');

        if ($key === null || $key === '') {
            return null;
        }

        foreach ($this->columns() as $column) {
            if (is_string($key) && $column['key'] === $key && ($column['sortable'] ?? false) === true) {
                return $key;
            }
        }

        throw ValidationException::withMessages(['sort' => 'The sort must name a sortable column of the card.']);
    }

    /**
     * Descending unless the request asks for ascending.
     *
     * @return 'asc'|'desc'
     *
     * @throws ValidationException when the direction is neither
     */
    protected function sortDirection(LatheRequest $request): string
    {
        $direction = $request->query('direction', 'desc');

        if ($direction !== 'asc' && $direction !== 'desc') {
            throw ValidationException::withMessages(['direction' => 'The direction must be asc or desc.']);
        }

        return $direction;
    }

    public function calculate(LatheRequest $request): mixed
    {
        // Before rows() runs, so a bad sort never reaches the subclass's query.
        $this->sortKey($request);
        $this->sortDirection($request);

        $columns = $this->columns();
        $sent = array_slice($this->rows($request), 0, self::MAX_ROWS);
        $rows = array_map(fn (array|MetricTableRow $row) => $row instanceof MetricTableRow ? $row->jsonSerialize() : $row, $sent);
        $value = [
            'columns' => $columns,
            'rows' => $rows,
            'emptyText' => $this->emptyText ?? Lathe::__('No Results Found...'),
        ];
        // A MetricTableRow has no cells to add up, so only the plain rows count.
        $summary = $this->summary($columns, array_values(array_filter($sent, is_array(...))));

        return $summary === [] ? $value : [...$value, 'summary' => $summary];
    }

    /**
     * The sum of each summary column's numbers over the rows sent, skipping cells that are not numbers;
     * none when no plain row was sent.
     *
     * @param  list<array{key: string, summary?: string}>  $columns
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, int|float>
     */
    private function summary(array $columns, array $rows): array
    {
        $summary = [];

        foreach ($columns as $column) {
            if (! isset($column['summary'])) {
                continue;
            }

            if ($column['summary'] !== 'sum') {
                throw new LogicException(static::class.' gives column "'.$column['key'].'" the summary "'.$column['summary'].'", and only "sum" is supported.');
            }

            $cells = array_column($rows, $column['key']);
            $summary[$column['key']] = array_sum(array_filter($cells, fn (mixed $cell) => is_int($cell) || is_float($cell)));
        }

        return $rows === [] ? [] : $summary;
    }
}
