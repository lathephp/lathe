<?php

namespace Lathe\Widgets\Concerns;

use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Preferences\UserPreference;

/**
 * A card's own choice, such as All, Paid or Shipped, which the user picks in a menu on the card
 * and the card reads with choice().
 */
trait HasChoices
{
    /** @var array<array-key, string> the labels by value */
    protected array $choiceOptions = [];

    protected ?string $choiceDefault = null;

    /**
     * Give the card a menu of choices. The default is the given value, else the first.
     *
     * @param  array<array-key, string>  $options  the labels by value
     *
     * @throws InvalidArgumentException
     */
    public function choices(array $options, ?string $default = null): static
    {
        if ($options === []) {
            throw new InvalidArgumentException(static::class.'::choices() needs at least one option.');
        }

        $default ??= (string) array_key_first($options);

        if (! array_key_exists($default, $options)) {
            throw new InvalidArgumentException(static::class."::choices() has the default [{$default}], which is not one of its options.");
        }

        $this->choiceOptions = $options;
        $this->choiceDefault = $default;

        return $this;
    }

    /**
     * The choice this request shows: the ?choice= value, else the one the user saved, else the
     * default. Null for a card with no choices.
     *
     * @throws ValidationException when ?choice= is not one of the options
     */
    public function choice(LatheRequest $request): ?string
    {
        if ($this->choiceOptions === []) {
            return null;
        }

        $asked = $request->query('choice');

        return $asked === null ? $this->savedChoice($request, $this->cacheOwner) : $this->validatedChoice($asked);
    }

    /**
     * The value when it is one of the options; a validation error otherwise.
     *
     * @internal
     *
     * @throws ValidationException
     */
    public function validatedChoice(mixed $value): string
    {
        $validated = Validator::make(['choice' => $value], ['choice' => ['required', 'string', Rule::in(array_map(strval(...), array_keys($this->choiceOptions)))]])->validate();

        return is_string($validated['choice'] ?? null) ? $validated['choice'] : '';
    }

    /**
     * The choice the user saved for this card where it is mounted, while it is still an option,
     * else the default. One lookup per request.
     *
     * @internal
     */
    public function savedChoice(LatheRequest $request, string $owner): string
    {
        $memo = 'lathe.choice:'.$owner.':'.static::uriKey();
        $known = $request->attributes->get($memo);

        if (is_string($known)) {
            return $known;
        }

        $saved = UserPreference::where('user_id', UserPreference::userId($request))->where('key', static::choicePreferenceKey($owner))->first()?->value['choice'] ?? null;
        $choice = is_string($saved) && array_key_exists($saved, $this->choiceOptions) ? $saved : (string) $this->choiceDefault;
        $request->attributes->set($memo, $choice);

        return $choice;
    }

    /**
     * Saves the user's choice for this card where it is mounted.
     *
     * @internal
     */
    public function saveChoice(LatheRequest $request, string $owner, string $choice): void
    {
        UserPreference::updateOrCreate(
            ['user_id' => UserPreference::userId($request), 'key' => static::choicePreferenceKey($owner)],
            ['value' => ['choice' => $choice]],
        );
    }

    /**
     * @internal
     */
    public function hasChoices(): bool
    {
        return $this->choiceOptions !== [];
    }

    /**
     * The preference key of a card's saved choice.
     */
    protected static function choicePreferenceKey(string $owner): string
    {
        return 'widget-choice:'.$owner.':'.static::uriKey();
    }

    /**
     * The descriptor's part: the options and the default, or nothing for a card without choices.
     *
     * @return array<string, mixed>
     */
    protected function choiceDescriptor(): array
    {
        if ($this->choiceOptions === []) {
            return [];
        }

        $choices = [];

        foreach ($this->choiceOptions as $value => $label) {
            $choices[] = ['value' => (string) $value, 'label' => $label];
        }

        return ['choices' => $choices, 'choice' => $this->choiceDefault];
    }
}
