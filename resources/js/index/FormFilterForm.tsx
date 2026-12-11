import { useTranslation } from '@lathephp/core';
import { type Ref, useId, useState } from 'react';
import { Button } from '../components/ui/Button';
import { FormField, stringValue } from '../fields/registry';
import type { IndexFilter } from './types';

interface FormFilterFormProps {
  ref: Ref<HTMLFormElement>;
  filter: IndexFilter;
  /** The inputs that hold a value, keyed by attribute, as filter[key][input] writes them. */
  onApply: (value: Record<string, string>) => void;
}

/** A form filter's inputs, drawn as the create form draws them, and Apply. */
export function FormFilterForm({ ref, filter, onApply }: FormFilterFormProps) {
  const { __ } = useTranslation();
  const prefix = useId();
  const fields = filter.fields ?? [];
  const [values, setValues] = useState<Record<string, unknown>>(() => Object.fromEntries(fields.map((field) => [field.attribute, field.value])));
  // An empty input drops out of the URL, as the server leaves it out.
  const set = Object.fromEntries(fields.flatMap(({ attribute }) => (stringValue(values[attribute]) === '' ? [] : [[attribute, stringValue(values[attribute])]])));

  return (
    <form
      ref={ref}
      className="grid gap-3 p-2"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(set);
      }}
    >
      {fields.map((field) => {
        const id = `${prefix}-${field.attribute}`;

        return (
          <div key={field.attribute} className="grid gap-1 text-sm">
            <label htmlFor={id} className="font-medium">
              {field.label}
            </label>
            <FormField
              field={field}
              value={values[field.attribute]}
              values={values}
              onChange={(value) => {
                setValues({ ...values, [field.attribute]: value });
              }}
              id={id}
              describedBy={undefined}
              invalid={false}
              disabled={false}
            />
          </div>
        );
      })}
      <Button type="submit" size="sm" className="justify-self-end" disabled={Object.keys(set).length === 0}>
        {__('Apply')}
      </Button>
    </form>
  );
}
