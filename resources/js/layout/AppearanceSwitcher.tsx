import { useTheme, useTranslation, type Appearance } from '@lathephp/core';
import { Monitor, Moon, Sun } from 'lucide-react';
import { DropdownMenuRadioItem } from '../components/ui/DropdownMenu';
import { ToggleGroup, toggleGroupItem } from '../components/ui/ToggleGroup';

const choices: [Appearance, typeof Sun][] = [
  ['light', Sun],
  ['dark', Moon],
  ['system', Monitor],
];

/**
 * Light, Dark and System as the style's toggle group inside the user menu. The choices stay menu
 * radios, so the menu's keys reach them. They show their icons alone: with their labels, the
 * segments of some styles (sera's 24 px padding) are wider than the menu.
 */
export function AppearanceSwitcher() {
  const { __ } = useTranslation();
  const { appearance, setAppearance } = useTheme();
  const labels: Record<Appearance, string> = { light: __('Light'), dark: __('Dark'), system: __('System') };

  return (
    <div className="lathe-appearance">
      <span aria-hidden="true">{__('Appearance')}</span>
      <ToggleGroup aria-label={__('Appearance')}>
        {choices.map(([choice, Icon]) => (
          <DropdownMenuRadioItem
            key={choice}
            checked={appearance === choice}
            {...toggleGroupItem}
            data-pressed={appearance === choice ? '' : undefined}
            onClick={() => {
              setAppearance(choice);
            }}
          >
            <Icon aria-hidden="true" />
            <span className="sr-only">{labels[choice]}</span>
          </DropdownMenuRadioItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
