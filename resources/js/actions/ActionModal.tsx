import { ApiError, formatNumber, request, toast, useTranslation } from '@lathephp/core';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Modal, ModalClose, ModalFooter, ModalHeader, ModalTitle } from '../components/Modal';
import { AssociatableEndpoint } from '../fields/relation/useAssociatable';
import type { FormFieldData } from '../fields/types';
import { FormRow } from '../records/FormFields';
import { typedPaths, useDependentFields, withRowValues } from '../records/useDependentFields';
import { firstErrors, initialValues } from '../records/useRecordForm';
import { StepBar } from './StepBar';
import type { ActionMeta } from './types';
import { Button } from '../components/ui/Button';

interface ActionForm {
  fields: FormFieldData[];
  /** A stepped form's steps, each naming its fields' attributes in order; absent for a plain form. */
  steps?: { label: string; fields: string[] }[];
  confirmText: string | null;
}

interface ActionModalProps {
  /** The API base of the Resource or lens: .../resources/orders or .../resources/orders/lenses/{lens}. */
  base: string;
  action: ActionMeta;
  count: number;
  /** The count as the confirm shows it, such as 10,000+ for a capped count; the number formatted by default. */
  label?: string;
  /** The record of a run on one record, so the confirm text can name it. */
  resourceId: string | number | null;
  onClose: () => void;
  /** Runs the action with the form's values; a 422 rejects with its ApiError and the modal shows it. */
  onRun: (fields: Record<string, unknown>) => Promise<void>;
  /** Checks one step's fields, numbered from 0, without running; a 422 rejects with its ApiError. */
  onCheck: (fields: Record<string, unknown>, step: number) => Promise<unknown>;
}

const sizes: Record<string, string> = {
  small: 'max-w-[400px]',
  medium: 'max-w-[520px]',
  large: 'max-w-[720px]',
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
  '5xl': 'max-w-5xl',
  '6xl': 'max-w-6xl',
  '7xl': 'max-w-7xl',
};

/**
 * Confirms an action and collects its fields. The fields resolve once per opening; a 422
 * shows its messages under the fields and keeps every value.
 */
export function ActionModal({ base, action, count, label = formatNumber(count), resourceId, onClose, onRun, onCheck }: ActionModalProps) {
  const { __ } = useTranslation();
  const titleId = useId();
  const [form, setForm] = useState<ActionForm | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  // The attributes the user typed in: a dependsOn patch never overwrites them.
  const [dirty, setDirty] = useState<ReadonlySet<string>>(() => new Set());
  const patches = useDependentFields({
    request: (targets, moved, all, typed, rows) => ({
      url: `${base}/action?${new URLSearchParams({ action: action.uriKey, field: moved[0] ?? '' }).toString()}`,
      method: 'PATCH',
      // A lookup that names rows names its top-level fields too, so the server reads them from the body.
      body: { values: Object.fromEntries(Object.entries(all).filter(([, value]) => !(value instanceof File))), dirty: typed, ...(rows.length > 0 ? { fields: targets, rows } : {}) },
    }),
    fields: form?.fields ?? [],
    values,
    dirty,
    apply: (changed) => {
      setValues((current) => ({ ...current, ...changed }));
    },
    applyRow: (attribute, index, changed) => {
      setValues((current) => ({ ...current, [attribute]: withRowValues(current[attribute], index, changed) }));
    },
  });
  const focusOn = useRef<string | null>(null);
  const steps = form?.steps;
  const last = steps === undefined || step === steps.length - 1;
  const shown = form === null ? [] : steps === undefined ? form.fields : form.fields.filter((field) => steps[step]?.fields.includes(field.attribute));

  // A move to another step puts the focus on its first field; the opening focus stays the Modal's.
  useLayoutEffect(() => {
    if (focusOn.current !== null) {
      document.getElementById(`action-${action.uriKey}-${focusOn.current}`)?.focus();
      focusOn.current = null;
    }
  });

  function go(index: number) {
    focusOn.current = steps?.[index]?.fields[0] ?? null;
    setStep(index);
  }

  // A 422 shows its messages and puts the focus on the first field to fix, opening an earlier
  // step that holds it, as the record form's failed save does.
  function refused(found: Record<string, string>) {
    setErrors(found);
    const first = form?.fields.find((field) => found[field.attribute] !== undefined)?.attribute;
    const at = first === undefined ? -1 : (steps?.findIndex((each) => each.fields.includes(first)) ?? -1);

    if (at !== -1 && at !== step) {
      setStep(at);
    }

    focusOn.current = first ?? null;
  }

  useEffect(() => {
    let live = true;

    const query = new URLSearchParams({ count: String(count), ...(resourceId === null ? {} : { resourceId: String(resourceId) }) });

    request<ActionForm>(`${base}/actions/${action.uriKey}/form?${query.toString()}`, { toastOnError: false })
      .then((loaded) => {
        if (live && loaded !== null) {
          setForm(loaded);
          setValues(initialValues(loaded.fields));
        }
      })
      .catch(() => {
        if (live) {
          toast.error(__('Something went wrong. Please try again.'));
          onClose();
        }
      });

    return () => {
      live = false;
    };
  }, [base, action.uriKey, count, resourceId, __, onClose]);

  async function submit() {
    setBusy(true);
    setErrors({});

    try {
      await onRun(values);
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        refused(firstErrors(error.data));
      }
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    setBusy(true);
    setErrors({});

    try {
      // The check posts JSON, so a file waits for the run, which sends it multipart.
      await onCheck(Object.fromEntries(Object.entries(values).filter(([, value]) => !(value instanceof File))), step);
      go(step + 1);
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        refused(firstErrors(error.data));
      } else {
        toast.error(__('Something went wrong. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  }

  // The page fills a plain confirm itself, since the server's number has no + for a capped count.
  // A :title, or a confirm a closure writes, needs the server's text.
  const own = action.confirmText !== null && !action.confirmText.includes(':title');
  const text = (own ? null : form?.confirmText) ?? action.confirmText?.replace(':count', label) ?? null;

  return (
    <Modal
      labelledBy={titleId}
      onClose={onClose}
      locked={busy}
      // The overlay scrolls a tall form, so a picker's list can hang below the dialog unclipped.
      className={action.style === 'fullscreen' ? 'h-[85vh] max-w-none overflow-y-auto' : (sizes[action.size] ?? sizes.medium)}
    >
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault();

          // Enter on a step before the last moves on, so it never runs a half-filled action.
          if (!busy && form !== null) {
            void (last ? submit() : next());
          }
        }}
      >
        {/* A confirm asks its question as the title; a form without one is titled by the action. */}
        <ModalHeader>
          <ModalTitle id={titleId}>{text ?? action.name}</ModalTitle>
        </ModalHeader>
        {steps !== undefined && <StepBar steps={steps.map((each) => each.label)} current={step} />}
        {errors.selection !== undefined && (
          <p role="alert" className="text-sm text-destructive">
            {errors.selection}
          </p>
        )}
        {form !== null && form.fields.length > 0 && (
          // A relation field looks its options up through the action, which declares it.
          <AssociatableEndpoint value={(attribute) => `${base}/action/associatable?${new URLSearchParams({ action: action.uriKey, field: attribute }).toString()}`}>
            {/* The rows sit 14 px apart with the label 6 px over its control. */}
            <div className="-my-[7px] flex flex-col [&>*]:gap-1.5 [&>*]:py-[7px]">
              {shown.map((each) => {
                const { visible, ...patch } = patches[each.key] ?? {};
                const field = { ...each, ...patch };

                return visible === false ? null : (
                  <FormRow
                    key={field.attribute}
                    field={field}
                    idPrefix={`action-${action.uriKey}`}
                    value={values[field.attribute]}
                    values={values}
                    error={errors[field.attribute]}
                    onChange={(value) => {
                      const before = values[field.attribute];
                      setDirty((current) => typedPaths(current, field.attribute, before, value));
                      setValues((current) => ({ ...current, [field.attribute]: value }));
                      // A changed field drops its old message; the next run checks it again.
                      setErrors((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== field.attribute)));
                    }}
                  />
                );
              })}
            </div>
          </AssociatableEndpoint>
        )}
        {/* Back sits at the start, as in the import; Cancel and the step's primary at the end.
            On a phone, Back and the primary share the top row and Cancel stretches under them. */}
        <ModalFooter className={step > 0 ? 'max-md:flex-row max-md:flex-wrap' : undefined}>
          {step > 0 && (
            <Button
              variant="outline"
              className="max-md:order-1"
              disabled={busy}
              onClick={() => {
                go(step - 1);
              }}
            >
              {__('Back')}
            </Button>
          )}
          {/* Only beside the others: an auto margin in the phone's stack would stop the stretch. */}
          <Button variant="outline" className={step > 0 ? 'max-md:order-3 max-md:basis-full md:ms-auto' : undefined} onClick={onClose}>
            {action.cancelButtonText}
          </Button>
          {/* A destructive action confirms with the solid destructive button. */}
          <Button
            type="submit"
            variant={last && action.destructive ? 'destructive-solid' : 'default'}
            className={step > 0 ? 'max-md:order-2 max-md:flex-1' : undefined}
            disabled={busy || form === null}
          >
            {!last ? __('Next') : busy && action.asBlob ? __('Preparing file') : action.confirmButtonText}
          </Button>
        </ModalFooter>
      </form>
      {form !== null && form.fields.length > 0 && <ModalClose onClick={onClose} />}
    </Modal>
  );
}
