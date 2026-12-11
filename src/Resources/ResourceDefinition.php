<?php

namespace Lathe\Resources;

use Closure;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Lathe\Attributes\Resource\ResourceAttribute;
use Lathe\Enums\ClickAction;
use Lathe\Enums\PaginationType;
use Lathe\Enums\TableStyle;
use Lathe\Query\CountStrategy;
use Lathe\Search\SearchableColumn;
use Lathe\Support\ConfigStore;
use LogicException;
use ReflectionAttribute;
use ReflectionClass;

/**
 * How a Resource is set up. Built once per class from its attributes and configure(), then frozen.
 *
 * @phpstan-consistent-constructor
 */
class ResourceDefinition
{
    /** @var class-string<Model>|null */
    protected ?string $model = null;

    /** @var string|Closure(Model): string */
    protected string|Closure $title = 'id';

    /** @var string|Closure(Model): string */
    protected string|Closure $subtitle = '';

    /** @var string|Closure(Model): string|null */
    protected string|Closure|null $globalSearchSubtitle = null;

    /** @var array{title?: string|null, badge?: string|null, value?: string|null, meta?: string|null} */
    protected array $phoneCard = [];

    /** @var array{badge?: string|null, meta?: string|null} */
    protected array $recordHeader = [];

    protected ?string $board = null;

    /** @var list<string> */
    protected array $with = [];

    /** @var list<string> */
    protected array $withCount = [];

    /** @var list<int|'all'>|null */
    protected ?array $perPage = null;

    protected ?string $group = null;

    protected ?string $icon = null;

    protected ?string $navigationLabel = null;

    protected bool $canonical = true;

    protected bool $displayInNavigation = true;

    protected bool $globallySearchable = false;

    /** @var list<string|SearchableColumn> */
    protected array $searchable = [];

    protected ?bool $softDeletes = null;

    protected bool $allowAll = false;

    /** @var array{0: class-string<\Lathe\Resources\Resource>, 1: string}|null */
    protected ?array $parent = null;

    /** @var (Closure(Request): bool)|null */
    protected ?Closure $seeCallback = null;

    protected int $maxPrimaryKeySize = PHP_INT_MAX;

    protected bool $savedTabs = false;

    /** Null means on when the model has an updated_at column. */
    protected ?bool $trafficCop = null;

    protected int $scoutSearchResults = 200;

    protected ?bool $useScout = null;

    protected ?int $polling = null;

    protected bool $showPollingToggle = false;

    protected float $debounce = 0.5;

    protected ?PaginationType $paginationType = null;

    protected ClickAction $clickAction = ClickAction::Detail;

    /** @var 'page'|'modal'|'sheet' */
    protected string $editIn = 'page';

    protected TableStyle $tableStyle = TableStyle::Default;

    protected bool $showColumnBorders = false;

    protected bool $borderless = false;

    protected bool $selectAllMatching = true;

    protected ?string $defaultGroup = null;

    protected bool $groupMenu = true;

    /** Takes the row's model, typed as its own class or as Model, and returns a tone or null. */
    protected ?Closure $rowTone = null;

    /** @var array{0: string, 1: 'asc'|'desc'}|null */
    protected ?array $defaultSort = null;

    protected CountStrategy $countStrategy = CountStrategy::Capped;

    /**
     * Overrides keyed by the config key they replace. An unset key is read from config
     * when asked, because a definition lives for the whole worker.
     *
     * @var array<string, int>
     */
    protected array $limits = [];

    protected bool $frozen = false;

    /**
     * @param  class-string<Model>  $model
     */
    public function model(string $model): static
    {
        return $this->set(fn () => $this->model = $model);
    }

    /**
     * @param  string|Closure(Model): string  $title
     */
    public function title(string|Closure $title): static
    {
        return $this->set(fn () => $this->title = $title);
    }

    /**
     * @param  string|Closure(Model): string  $subtitle
     */
    public function subtitle(string|Closure $subtitle): static
    {
        return $this->set(fn () => $this->subtitle = $subtitle);
    }

    /**
     * The index columns a row's card shows below 768 px, by field key. A slot left out is picked
     * from the index: the record's title, the first badge, the first number and the first relation.
     */
    public function phoneCard(?string $title = null, ?string $badge = null, ?string $value = null, ?string $meta = null): static
    {
        return $this->set(fn () => $this->phoneCard = array_filter(['title' => $title, 'badge' => $badge, 'value' => $value, 'meta' => $meta], fn (?string $key) => $key !== null));
    }

    /**
     * Show the list as a Board too: one column per option of this index field, which must be an
     * inline select of at most 12 options. A move between columns is that field's inline edit.
     * Null drops a board a parent Resource set.
     */
    public function board(?string $field): static
    {
        return $this->set(fn () => $this->board = $field);
    }

    /**
     * The detail fields a record page's header shows, by field key: the badge beside the title
     * (the first badge when left out) and the meta line, "<Label> <value>" in place of the subtitle.
     */
    public function recordHeader(?string $badge = null, ?string $meta = null): static
    {
        return $this->set(fn () => $this->recordHeader = array_filter(['badge' => $badge, 'meta' => $meta], fn (?string $key) => $key !== null));
    }

    /**
     * Relations always eager-loaded.
     *
     * @param  list<string>  $relations
     */
    public function with(array $relations): static
    {
        return $this->set(fn () => $this->with = $relations);
    }

    /**
     * Relations the list counts in its rows query, each read as `{relation}_count` on the row's
     * model, so a cell can show a count without a query per row.
     *
     * @param  list<string>  $relations
     */
    public function withCount(array $relations): static
    {
        return $this->set(fn () => $this->withCount = $relations);
    }

    /**
     * Page size options; the first is the default and must be a number. 'all' lists every
     * matching row on one page while they number no more than the count cap.
     *
     * @param  list<int|'all'>  $options
     */
    public function perPage(array $options): static
    {
        return $this->set(fn () => $this->perPage = $options);
    }

    public function group(?string $group): static
    {
        return $this->set(fn () => $this->group = $group);
    }

    public function icon(?string $icon): static
    {
        return $this->set(fn () => $this->icon = $icon);
    }

    public function navigationLabel(?string $label): static
    {
        return $this->set(fn () => $this->navigationLabel = $label);
    }

    /**
     * Whether forModel() returns this Resource for its model.
     */
    public function canonical(bool $canonical = true): static
    {
        return $this->set(fn () => $this->canonical = $canonical);
    }

    /**
     * Declare this Resource a child of the parent's relation, as Order's items: it sets the
     * detail breadcrumbs and which relation a create under via may name.
     *
     * @param  class-string<\Lathe\Resources\Resource>  $parent
     */
    public function parent(string $parent, string $relationship): static
    {
        return $this->set(fn () => $this->parent = [$parent, $relationship]);
    }

    public function displayInNavigation(bool $display = true): static
    {
        return $this->set(fn () => $this->displayInNavigation = $display);
    }

    public function globallySearchable(bool $searchable = true): static
    {
        return $this->set(fn () => $this->globallySearchable = $searchable);
    }

    /**
     * The columns `q` searches. A bare string matches by prefix.
     *
     * @param  list<string|SearchableColumn>  $columns
     */
    public function searchable(array $columns): static
    {
        return $this->set(fn () => $this->searchable = $columns);
    }

    /**
     * Null detects the SoftDeletes trait on the model.
     */
    public function softDeletes(?bool $softDeletes = true): static
    {
        return $this->set(fn () => $this->softDeletes = $softDeletes);
    }

    /**
     * Skip every policy check for this Resource. Logs a warning at boot.
     */
    public function allowAll(bool $allow = true): static
    {
        return $this->set(fn () => $this->allowAll = $allow);
    }

    /**
     * Hide the Resource from requests the callback refuses; every endpoint then answers 403.
     *
     * @param  Closure(Request): bool  $callback
     */
    public function canSee(Closure $callback): static
    {
        return $this->set(fn () => $this->seeCallback = $callback);
    }

    /**
     * Largest integer key the key search accepts.
     */
    public function maxPrimaryKeySize(int $size): static
    {
        return $this->set(fn () => $this->maxPrimaryKeySize = $size);
    }

    public function savedTabs(bool $enabled = true): static
    {
        return $this->set(fn () => $this->savedTabs = $enabled);
    }

    /**
     * Refuse an edit of a record that changed since the form loaded.
     */
    public function trafficCop(bool $enabled = true): static
    {
        return $this->set(fn () => $this->trafficCop = $enabled);
    }

    public function scoutSearchResults(int $results): static
    {
        return $this->set(fn () => $this->scoutSearchResults = $results);
    }

    /**
     * Null detects the Scout Searchable trait on the model.
     */
    public function useScout(?bool $use = true): static
    {
        return $this->set(fn () => $this->useScout = $use);
    }

    /**
     * Seconds between index refreshes.
     */
    public function polling(int $seconds): static
    {
        return $this->set(fn () => $this->polling = $seconds);
    }

    public function showPollingToggle(bool $show = true): static
    {
        return $this->set(fn () => $this->showPollingToggle = $show);
    }

    /**
     * Seconds the search box waits before it queries.
     */
    public function debounce(float $seconds): static
    {
        return $this->set(fn () => $this->debounce = $seconds);
    }

    public function paginationType(PaginationType $type): static
    {
        return $this->set(fn () => $this->paginationType = $type);
    }

    public function clickAction(ClickAction $action): static
    {
        return $this->set(fn () => $this->clickAction = $action);
    }

    /**
     * Where Edit opens the edit form from the list and the record page: its own page, a dialog
     * or a sheet from the right: 'page', 'modal' or 'sheet'. The edit URL opens the page whatever this says.
     */
    public function editIn(string $surface): static
    {
        if (! in_array($surface, ['page', 'modal', 'sheet'], true)) {
            throw new InvalidArgumentException("editIn: the edit form opens in 'page', 'modal' or 'sheet'; got '{$surface}'.");
        }

        return $this->set(fn () => $this->editIn = $surface);
    }

    public function tableStyle(TableStyle $style): static
    {
        return $this->set(fn () => $this->tableStyle = $style);
    }

    public function showColumnBorders(bool $show = true): static
    {
        return $this->set(fn () => $this->showColumnBorders = $show);
    }

    /**
     * No dividers between fields in forms and details.
     */
    public function borderless(bool $borderless = true): static
    {
        return $this->set(fn () => $this->borderless = $borderless);
    }

    /**
     * Row-grouping id applied when the URL has none.
     */
    public function defaultGroup(string $group): static
    {
        return $this->set(fn () => $this->defaultGroup = $group);
    }

    /**
     * The tone of a record's row on the list: success, warning, danger, info or muted, or null
     * for none. The closure takes the row's model, typed as its own class or as Model.
     */
    public function rowTone(Closure $tone): static
    {
        return $this->set(fn () => $this->rowTone = $tone);
    }

    /**
     * Whether the toolbar offers the Group menu. Without it, ?group= and the default group
     * still group the rows.
     */
    public function groupMenu(bool $show = true): static
    {
        return $this->set(fn () => $this->groupMenu = $show);
    }

    /**
     * The column the index sorts by when the URL and the saved tab name no sort.
     *
     * @param  'asc'|'desc'  $direction
     */
    public function defaultSort(string $column, string $direction = 'asc'): static
    {
        return $this->set(fn () => $this->defaultSort = [$column, $direction]);
    }

    public function globalSearchResults(int $results): static
    {
        return $this->limit('global_search.results', $results);
    }

    /**
     * The line under a record's title in the search palette, in place of the subtitle.
     * A closure may read the relations with() eager loads.
     *
     * @param  string|Closure(Model): string  $subtitle
     */
    public function globalSearchSubtitle(string|Closure $subtitle): static
    {
        return $this->set(fn () => $this->globalSearchSubtitle = $subtitle);
    }

    /**
     * Rows above which a bulk run becomes a queued batch.
     */
    public function bulkInlineMax(int $max): static
    {
        return $this->limit('limits.bulk_inline_max', $max);
    }

    /**
     * How the index counts rows. A null cap keeps limits.count_cap.
     */
    public function countStrategy(CountStrategy $strategy, ?int $cap = null): static
    {
        $this->set(fn () => $this->countStrategy = $strategy);

        return $cap === null ? $this : $this->limit('limits.count_cap', $cap);
    }

    public function pickerResults(int $results): static
    {
        return $this->limit('limits.picker_results', $results);
    }

    public function searchTermChars(int $chars): static
    {
        return $this->limit('limits.search_term_chars', $chars);
    }

    public function searchTermWords(int $words): static
    {
        return $this->limit('limits.search_term_words', $words);
    }

    /**
     * Filter options above this count become a remote picker.
     */
    public function filterRemoteThreshold(int $threshold): static
    {
        return $this->limit('limits.filter_remote_threshold', $threshold);
    }

    public function idListMax(int $max): static
    {
        return $this->limit('limits.id_list_max', $max);
    }

    /**
     * Whether the list offers "Select all N" and accepts a select-all-matching selection. Off, the
     * server answers 422 to one, so a forged request cannot reach rows nobody ticked.
     */
    public function selectAllMatching(bool $offer = true): static
    {
        return $this->set(fn () => $this->selectAllMatching = $offer);
    }

    public function offersSelectAllMatching(): bool
    {
        return $this->selectAllMatching;
    }

    public function hasSeeCallback(): bool
    {
        return $this->seeCallback !== null;
    }

    public function seenBy(Request $request): bool
    {
        return $this->seeCallback === null || ($this->seeCallback)($request);
    }

    /**
     * A definition built from the class attributes alone.
     *
     * @param  class-string  $class
     */
    public static function fromAttributes(string $class): static
    {
        return (new static)->applyClassAttributes($class);
    }

    /**
     * Apply the Resource attributes of the class and its parents, the nearest last so it wins.
     *
     * @param  class-string  $class
     */
    public function applyClassAttributes(string $class): static
    {
        $classes = [];

        for ($reflection = new ReflectionClass($class); $reflection !== false; $reflection = $reflection->getParentClass()) {
            array_unshift($classes, $reflection);
        }

        foreach ($classes as $reflection) {
            foreach ($reflection->getAttributes(ResourceAttribute::class, ReflectionAttribute::IS_INSTANCEOF) as $attribute) {
                $attribute->newInstance()->apply($this);
            }
        }

        return $this;
    }

    public function freeze(): static
    {
        $this->frozen = true;

        return $this;
    }

    /**
     * @return class-string<Model>|null
     */
    public function getModel(): ?string
    {
        return $this->model;
    }

    /**
     * @return string|Closure(Model): string
     */
    public function getTitle(): string|Closure
    {
        return $this->title;
    }

    /**
     * @return string|Closure(Model): string
     */
    public function getSubtitle(): string|Closure
    {
        return $this->subtitle;
    }

    /**
     * @return array{title?: string|null, badge?: string|null, value?: string|null, meta?: string|null}
     */
    public function getPhoneCard(): array
    {
        return $this->phoneCard;
    }

    public function getBoard(): ?string
    {
        return $this->board;
    }

    /**
     * @return array{badge?: string|null, meta?: string|null}
     */
    public function getRecordHeader(): array
    {
        return $this->recordHeader;
    }

    /**
     * @return list<string>
     */
    public function getWith(): array
    {
        return $this->with;
    }

    /**
     * @return list<string>
     */
    public function getWithCount(): array
    {
        return $this->withCount;
    }

    /**
     * @return list<int|'all'>|null
     */
    public function getPerPage(): ?array
    {
        return $this->perPage;
    }

    public function getGroup(): ?string
    {
        return $this->group;
    }

    public function getIcon(): ?string
    {
        return $this->icon;
    }

    public function getNavigationLabel(): ?string
    {
        return $this->navigationLabel;
    }

    public function isCanonical(): bool
    {
        return $this->canonical;
    }

    /**
     * @return array{0: class-string<\Lathe\Resources\Resource>, 1: string}|null
     */
    public function getParent(): ?array
    {
        return $this->parent;
    }

    public function shouldDisplayInNavigation(): bool
    {
        return $this->displayInNavigation;
    }

    public function isGloballySearchable(): bool
    {
        return $this->globallySearchable;
    }

    /**
     * @return list<string|SearchableColumn>
     */
    public function getSearchable(): array
    {
        return $this->searchable;
    }

    public function usesSoftDeletes(): bool
    {
        if ($this->softDeletes !== null || $this->model === null) {
            return $this->softDeletes === true;
        }

        return in_array(SoftDeletes::class, class_uses_recursive($this->model), true);
    }

    public function allowsAll(): bool
    {
        return $this->allowAll;
    }

    public function getMaxPrimaryKeySize(): int
    {
        return $this->maxPrimaryKeySize;
    }

    public function usesSavedTabs(): bool
    {
        return $this->savedTabs;
    }

    /**
     * Whether an update checks the stale-edit token: on by default when the model keeps updated_at.
     */
    public function usesTrafficCop(): bool
    {
        return ($this->trafficCop ?? true) && $this->modelKeepsUpdatedAt();
    }

    /**
     * The stated choice, or null when trafficCop() was never called.
     */
    public function getTrafficCop(): ?bool
    {
        return $this->trafficCop;
    }

    public function modelKeepsUpdatedAt(): bool
    {
        $model = $this->model === null ? null : new $this->model;

        return $model !== null && $model->usesTimestamps() && $model->getUpdatedAtColumn() !== null;
    }

    public function getScoutSearchResults(): int
    {
        return $this->scoutSearchResults;
    }

    public function getUseScout(): ?bool
    {
        return $this->useScout;
    }

    /**
     * Whether searches go through Scout: useScout() when set, else the model's Scout trait.
     */
    public function usesScout(): bool
    {
        return $this->useScout ?? $this->modelIsScoutSearchable();
    }

    public function modelIsScoutSearchable(): bool
    {
        return $this->model !== null && in_array('Laravel\\Scout\\Searchable', class_uses_recursive($this->model), true);
    }

    public function getPolling(): ?int
    {
        return $this->polling;
    }

    public function shouldShowPollingToggle(): bool
    {
        return $this->showPollingToggle;
    }

    public function getDebounce(): float
    {
        return $this->debounce;
    }

    /**
     * Without a count there is no last page to link to, so a Resource that counts nothing pages simply.
     */
    public function getPaginationType(): PaginationType
    {
        if ($this->countStrategy === CountStrategy::None) {
            return PaginationType::Simple;
        }

        return $this->paginationType
            ?? PaginationType::tryFrom($this->config()->string('pagination.type'))
            ?? PaginationType::Links;
    }

    public function getClickAction(): ClickAction
    {
        return $this->clickAction;
    }

    public function getTableStyle(): TableStyle
    {
        return $this->tableStyle;
    }

    public function shouldShowColumnBorders(): bool
    {
        return $this->showColumnBorders;
    }

    public function isBorderless(): bool
    {
        return $this->borderless;
    }

    public function getDefaultGroup(): ?string
    {
        return $this->defaultGroup;
    }

    public function getRowTone(): ?Closure
    {
        return $this->rowTone;
    }

    public function showsGroupMenu(): bool
    {
        return $this->groupMenu;
    }

    /**
     * @return array{0: string, 1: 'asc'|'desc'}|null
     */
    public function getDefaultSort(): ?array
    {
        return $this->defaultSort;
    }

    public function getGlobalSearchResults(): int
    {
        return $this->getLimit('global_search.results');
    }

    /**
     * The search palette's line under the title: the global search subtitle, else the subtitle.
     *
     * @return string|Closure(Model): string
     */
    public function getGlobalSearchSubtitle(): string|Closure
    {
        return $this->globalSearchSubtitle ?? $this->subtitle;
    }

    public function getBulkInlineMax(): int
    {
        return $this->getLimit('limits.bulk_inline_max');
    }

    public function getCountStrategy(): CountStrategy
    {
        return $this->countStrategy;
    }

    public function getCountCap(): int
    {
        return $this->getLimit('limits.count_cap');
    }

    public function getPickerResults(): int
    {
        return $this->getLimit('limits.picker_results');
    }

    public function getSearchTermChars(): int
    {
        return $this->getLimit('limits.search_term_chars');
    }

    public function getSearchTermWords(): int
    {
        return $this->getLimit('limits.search_term_words');
    }

    public function getFilterRemoteThreshold(): int
    {
        return $this->getLimit('limits.filter_remote_threshold');
    }

    public function getIdListMax(): int
    {
        return $this->getLimit('limits.id_list_max');
    }

    /**
     * Every option with config fallbacks resolved, as the index page reads them.
     *
     * @return array<string, mixed>
     */
    public function options(): array
    {
        return [
            'perPage' => $this->perPage ?: array_values(array_filter((array) $this->config()->get('pagination.per_page_options', []), 'is_int')),
            'maxPrimaryKeySize' => $this->maxPrimaryKeySize,
            'canonical' => $this->canonical,
            'softDeletes' => $this->usesSoftDeletes(),
            'savedTabs' => $this->savedTabs,
            'trafficCop' => $this->trafficCop ?? true,
            'globallySearchable' => $this->globallySearchable,
            'scoutSearchResults' => $this->scoutSearchResults,
            'useScout' => $this->useScout,
            'polling' => $this->polling,
            'showPollingToggle' => $this->showPollingToggle,
            'debounce' => $this->debounce,
            'paginationType' => $this->getPaginationType()->value,
            'clickAction' => $this->clickAction->value,
            'tableStyle' => $this->tableStyle->value,
            'showColumnBorders' => $this->showColumnBorders,
            'borderless' => $this->borderless,
            'globalSearchResults' => $this->getGlobalSearchResults(),
            'bulkInlineMax' => $this->getBulkInlineMax(),
            'countStrategy' => $this->countStrategy->value,
            'countCap' => $this->getCountCap(),
            'pickerResults' => $this->getPickerResults(),
            'searchTermChars' => $this->getSearchTermChars(),
            'searchTermWords' => $this->getSearchTermWords(),
            'filterRemoteThreshold' => $this->getFilterRemoteThreshold(),
            'idListMax' => $this->getIdListMax(),
            'selectAllMatching' => $this->selectAllMatching,
            'defaultGroup' => $this->defaultGroup,
            'editIn' => $this->editIn,
        ];
    }

    protected function limit(string $key, int $value): static
    {
        return $this->set(fn () => $this->limits[$key] = $value);
    }

    protected function getLimit(string $key): int
    {
        return $this->limits[$key] ?? $this->config()->integer($key);
    }

    protected function config(): ConfigStore
    {
        return app(ConfigStore::class);
    }

    /**
     * @param  Closure(): mixed  $change
     */
    protected function set(Closure $change): static
    {
        if ($this->frozen) {
            throw new LogicException('A Resource definition cannot change after it is built.');
        }

        $change();

        return $this;
    }
}
