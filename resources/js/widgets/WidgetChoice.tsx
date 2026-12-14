import { useTranslation } from '@lathephp/core';
import { Select } from '../components/ui/Select';

interface WidgetChoiceProps {
  /** The card's name, which names the menu for a screen reader. */
  name: string;
  choices: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}

/** A card's own choice, as a small menu in its header row. */
export function WidgetChoice({ name, choices, value, onChange }: WidgetChoiceProps) {
  const { __ } = useTranslation();

  return <Select aria-label={__(':title choice', { title: name })} size="sm" value={value} options={choices} onChange={onChange} />;
}
