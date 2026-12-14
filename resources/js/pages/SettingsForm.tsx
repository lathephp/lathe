import { Head } from '@inertiajs/react';
import { ApiError, request, toast, useLathe, useTranslation } from '@lathephp/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '../components/ui/Button';
import type { FieldSchema, FormFieldData, LayoutBlock } from '../fields/types';
import { PageHeader } from '../layout/PageHeader';
import { ErrorSummary } from '../records/ErrorSummary';
import { FormRow } from '../records/FormFields';
import { RecordLayout } from '../records/RecordLayout';
import { useLeaveGuard } from '../records/useLeaveGuard';
import { firstErrors, formChanged } from '../records/useRecordForm';

interface SettingsPayload {
  fields: (FieldSchema & { required?: boolean; readonly?: boolean })[];
  layout: LayoutBlock[];
  values: Record<string, unknown>;
}

/**
 * The form of a SettingsPage: its fields in their sections and tabs, loaded from the page's
 * settings API and saved with one PUT. A 422 shows each message under its field and in a summary;
 * what was last loaded or saved is the baseline, so leaving with a different value asks first.
 */
export default function SettingsForm({ pageKey, title }: { pageKey: string; title: string }) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const endpoint = `${apiPath}/pages/${pageKey}/settings`;
  const formRef = useRef<HTMLFormElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [payload, setPayload] = useState<SettingsPayload | null>(null);
  const [baseline, setBaseline] = useState<Record<string, unknown>>({});
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void request<SettingsPayload>(endpoint).then((data) => {
      if (data !== null) {
        const loaded = Object.fromEntries(data.fields.map((field) => [field.attribute, data.values[field.attribute] ?? null]));

        setPayload(data);
        setBaseline(loaded);
        setValues(loaded);
      }
    });
  }, [endpoint]);

  const fields = useMemo<FormFieldData[]>(() => (payload?.fields ?? []).map((field) => ({ ...field, value: baseline[field.attribute] ?? null })), [payload, baseline]);
  const dirty = formChanged(values, fields);
  useLeaveGuard(useCallback(() => formChanged(values, fields), [values, fields]));

  // A failed save moves focus to the first field it marked, once per save.
  useEffect(() => {
    if (failures > 0) {
      summaryRef.current?.scrollIntoView({ block: 'start' });
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus({ preventScroll: true });
    }
  }, [failures]);

  async function save() {
    setBusy(true);
    setErrors({});

    try {
      await request(endpoint, { method: 'PUT', body: values, toastOnError: false });
      setBaseline(values);
      toast.success(__('Settings saved.'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        // The summary lists the fields, so no toast repeats it: on a short page the bar sits above
        // the shell's footer, and the toast, raised to clear a bar at the viewport's foot, covers Save.
        setErrors(firstErrors(error.data));
        setFailures((count) => count + 1);
      } else {
        toast.error(__('Something went wrong. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  }

  const byKey = new Map(fields.map((field) => [field.key, field]));
  const errorKeys = new Set(Object.keys(errors));

  return (
    <div className="flex flex-1 flex-col">
      <Head title={title} />
      <div className="mx-auto w-full max-w-[880px]">
        <PageHeader title={title} />
      </div>
      {payload === null ? (
        <div aria-hidden="true" className="mx-auto mt-5 h-64 w-full max-w-[880px] rounded-xl bg-muted" />
      ) : (
        <form
          ref={formRef}
          data-lathe-form
          noValidate
          className="mt-5 flex flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="mx-auto mb-6 w-full max-w-[880px] space-y-5">
            <ErrorSummary ref={summaryRef} errors={errors} fields={fields} idPrefix="field" />
            <RecordLayout
              blocks={payload.layout}
              errorKeys={errorKeys}
              renderField={(key) => {
                const field = byKey.get(key);

                return field === undefined ? null : (
                  <FormRow
                    field={field}
                    idPrefix="field"
                    value={values[field.attribute] ?? null}
                    values={values}
                    error={errors[field.attribute]}
                    onChange={(value) => {
                      setValues((current) => ({ ...current, [field.attribute]: value }));
                    }}
                  />
                );
              }}
            />
          </div>
          {/* The window scrolls the shell, so the bar stays at the bottom of the viewport while the form does. */}
          <div data-lathe-form-footer className="lathe-form-footer sticky bottom-0 z-10">
            <div>
              {dirty ? (
                <span className="lathe-form-status">
                  <span aria-hidden="true" />
                  {__('Unsaved changes')}
                </span>
              ) : null}
              <Button type="submit" disabled={busy}>
                {__('Save')}
              </Button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
