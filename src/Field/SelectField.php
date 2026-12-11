<?php

namespace Lathe\Field;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Validation\Rule;
use InvalidArgumentException;
use Lathe\Field\Contracts\FilterableField;
use Lathe\Filters\FieldOptionsFilter;
use Lathe\Filters\Filter;
use Lathe\Http\Requests\LatheRequest;
use LogicException;

/**
 * One value out of a list of options.
 */
class SelectField extends Field implements FilterableField
{
    use HasOptions {
        jsonSerialize as optionsJsonSerialize;
    }

    protected string $component = 'select-field';

    /** The tones a badge can take, each a pair of the theme's colour tokens. */
    public const array BADGE_TONES = ['neutral', 'primary', 'info', 'success', 'warning', 'danger'];

    /** @var array<array-key, string>|null */
    protected ?array $badges = null;

    /** @var list<string|int>|null */
    protected ?array $meterExcept = null;

    /**
     * Show each value as a badge in the tone the map gives it: neutral, primary, info,
     * success, warning or danger. A value the map does not name is neutral.
     *
     * @param  array<array-key, string>  $tones  value => tone
     */
    public function badges(array $tones): static
    {
        foreach ($tones as $tone) {
            if (! in_array($tone, self::BADGE_TONES, true)) {
                throw new InvalidArgumentException("The badge tone [{$tone}] is not one of ".implode(', ', self::BADGE_TONES).'.');
            }
        }

        $this->mutate();
        $this->badges = $tones;

        return $this;
    }

    /**
     * Show the value as a status meter: the options in declared order, minus the ones in
     * $except, are its ticks (2 to 5). A value fills the ticks up to its place; a value in
     * $except shows every tick empty. The count is checked when fields() builds.
     *
     * @param  list<string|int>  $except  option values that are not ticks
     */
    public function meter(array $except = []): static
    {
        $this->mutate();
        $this->meterExcept = $except;

        return $this;
    }

    /**
     * filterable() with no options of its own lists the field's options, unless they are remote:
     * a range filter means nothing for a status.
     */
    public function makeFieldFilter(): Filter
    {
        if ($this->filterOptions !== null || $this->isRemote()) {
            return parent::makeFieldFilter();
        }

        return new FieldOptionsFilter($this->label, $this->attribute, array_column($this->resolvedOptions(), 'label', 'value'), $this->filterCallback);
    }

    /**
     * Check the meter once the options are known, so meter() and options() work in either order.
     */
    public function freeze(): static
    {
        $this->meterTicks();

        return parent::freeze();
    }

    /**
     * The tick values in declared order, or null without a meter. A field reaches the page
     * frozen through fields(), or unfrozen as a lens column or a repeater line, so both check here.
     *
     * @return list<string|int>|null
     */
    private function meterTicks(): ?array
    {
        if ($this->meterExcept === null) {
            return null;
        }

        if ($this->isRemote()) {
            throw new LogicException("The meter of the field [{$this->label}] needs inline options, not remote ones.");
        }

        $except = array_map(strval(...), $this->meterExcept);
        $ticks = array_values(array_filter($this->optionValues(), fn (string $value): bool => ! in_array($value, $except, true)));
        $count = count($ticks);

        if ($count < 2 || $count > 5) {
            throw new LogicException("The meter of the field [{$this->label}] needs 2 to 5 ticks; it has {$count}.");
        }

        return $ticks;
    }

    /**
     * Whether the values show as badges.
     */
    public function hasBadges(): bool
    {
        return $this->badges !== null;
    }

    /**
     * @return array<string, mixed>
     */
    public function jsonSerialize(): array
    {
        return [...$this->optionsJsonSerialize(), 'badges' => $this->badges, 'meter' => $this->meterTicks()];
    }

    /**
     * The submitted value must be one of the options, the record's own when they name it. A
     * select with no options of its own (its list arrives from a dependency) states no list
     * to check against.
     */
    public function getRules(FieldContext $context, ?LatheRequest $request = null, ?Model $model = null): array
    {
        $rules = parent::getRules($context, $request, $model);
        $values = $this->optionValues($model);
        $remote = $this->remoteValuesRule();

        // A record's own options always state the list, even an empty one: a record that may take no value refuses every one.
        $checked = $values !== [] || ($model !== null && $this->hasRecordOptions());

        if ($checked) {
            $values = [...$values, ...$this->undoneValues($request)];
        }

        return match (true) {
            $checked => [...$rules, $this->attribute => [...$rules[$this->attribute], Rule::in($values)]],
            $remote !== null => [...$rules, $this->attribute => [...$rules[$this->attribute], $remote]],
            default => $rules,
        };
    }

    protected function supportsInline(): bool
    {
        return true;
    }
}
