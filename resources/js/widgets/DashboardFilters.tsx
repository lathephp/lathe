import { useTranslation } from '@lathephp/core';
import { useId } from 'react';
import { Button } from '../components/ui/Button';
import { FormField, stringValue } from '../fields/registry';
import type { FormFieldData } from '../fields/types';
import type { DashboardFilterValues } from './types';

interface DashboardFiltersProps {
  fields: FormFieldData[];
  values: DashboardFilterValues;
  /** The field's new value, or undefined when it holds nothing. */
  onChange: (attribute: string, value: string | string[] | undefined) => void;
  onClear: () => void;
}

/** What a field's value is as a filter: its strings, or nothing when it is empty. */
function cleaned(value: unknown): string | string[] | undefined {
  if (Array.isArray(value)) {
    const items = value.map(stringValue).filter((item) => item !== '');

    return items.length === 0 ? undefined : items;
  }

  const text = stringValue(value);

  return text === '' ? undefined : text;
}

/**
 * The dashboard's filter fields in a row under the header, each labelled as a form filter's inputs are, and Clear filters once one holds a value.
 * The fields line up by their tops: a searchable select draws its Search box above the select, and a multi-select its chips below.
 */
export function DashboardFilters({ fields, values, onChange, onClear }: DashboardFiltersProps) {
  const { __ } = useTranslation();
  const prefix = useId();

  return (
    <div role="group" aria-label={__('Filters')} className="flex flex-wrap items-start gap-3">
      {fields.map((field) => {
        const id = `${prefix}-${field.attribute}`;

        return (
          <div key={field.attribute} className="grid w-56 gap-1.5 text-sm max-md:w-full">
            <label htmlFor={id} className="cn-label">
              {field.label}
            </label>
            <FormField
              field={field}
              value={values[field.attribute] ?? null}
              values={values}
              onChange={(value) => {
                onChange(field.attribute, cleaned(value));
              }}
              id={id}
              describedBy={undefined}
              invalid={false}
              disabled={false}
            />
          </div>
        );
      })}
      {Object.keys(values).length > 0 && (
        <Button variant="ghost" size="sm" className="self-end" onClick={onClear}>
          {__('Clear filters')}
        </Button>
      )}
    </div>
  );
}
