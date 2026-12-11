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

/** A form filter's inputs under its name, each labelled as the action dialog labels its fields, and Apply. */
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
      aria-labelledby={`${prefix}-title`}
      className="grid gap-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onApply(set);
      }}
    >
      <div className="cn-popover-header">
        <h2 id={`${prefix}-title`} className="cn-popover-title">
          {filter.name}
        </h2>
      </div>
      {fields.map((field) => {
        const id = `${prefix}-${field.attribute}`;

        return (
          <div key={field.attribute} className="grid gap-1.5 text-sm">
            <label htmlFor={id} className="cn-label">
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
      {/* On a phone, Apply stands at the 40 px of the search box above it. */}
      <Button type="submit" size="sm" className="justify-self-end max-md:h-10" disabled={Object.keys(set).length === 0}>
        {__('Apply')}
      </Button>
    </form>
  );
}
