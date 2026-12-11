import { router } from '@inertiajs/react';
import { request, toast, useLathe, useTranslation } from '@lathephp/core';
import { X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Modal, ModalFooter, ModalTitle } from '../components/Modal';
import { Button } from '../components/ui/Button';
import type { FormPayload } from '../fields/types';
import { ConflictDialog } from './ConflictDialog';
import { ErrorSummary } from './ErrorSummary';
import { FormFields } from './FormFields';
import { ReauthModal } from './ReauthModal';
import { useLeaveGuard } from './useLeaveGuard';
import { useRecordForm } from './useRecordForm';

interface EditSurfaceProps {
  uriKey: string;
  singularLabel: string;
  id: string | number;
  /** The record's title, which heads the dialog. */
  title: string;
  /** A sheet from the right edge rather than a centred dialog. */
  sheet: boolean;
  onClose: () => void;
}

// A centred dialog as wide as the import dialog, or a full-height sheet along the right edge. Both
// lay out their own padding, and the body scrolls between the header and the footer. The dialog
// has its height from the click, so it never grows when the form arrives, and fills a phone's screen.
const dialogClass = 'flex max-h-[80vh] w-full max-w-[720px] flex-col gap-0 p-0 md:h-[80vh] max-md:h-svh max-md:max-h-svh max-md:rounded-none max-md:before:hidden';
const sheetClass = 'fixed inset-y-0 right-0 flex h-full w-full max-w-[560px] animate-in flex-col gap-0 p-0 duration-200 slide-in-from-right max-md:before:hidden md:rounded-e-none md:border-y-0 md:border-e-0';

/**
 * A record's edit form over the page it was opened from; saving closes it and reloads the page
 * behind. One modal holds the loading line and then the form, so the sheet slides in once.
 */
export function EditSurface({ uriKey, singularLabel, id, title, sheet, onClose }: EditSurfaceProps) {
  const { __ } = useTranslation();
  const { apiPath } = useLathe();
  const titleId = useId();
  const [form, setForm] = useState<FormPayload | null>(null);
  // The form's dirty flag once it has loaded; a loading surface holds nothing to lose.
  const dirtyRef = useRef<() => boolean>(() => false);

  useEffect(() => {
    const abort = new AbortController();

    request<FormPayload>(`${apiPath}/resources/${uriKey}/${String(id)}/update-fields`, { signal: abort.signal, toastOnError: false }).then(
      (payload) => {
        if (payload === null) {
          onClose();
        } else {
          setForm(payload);
        }
      },
      () => {
        if (!abort.signal.aborted) {
          toast.error(__('Something went wrong. Please try again.'));
          onClose();
        }
      },
    );

    return () => {
      abort.abort();
    };
    // The form loads once, when the surface opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape, the scrim, the X and Cancel all ask first while the form holds unsaved changes.
  function close() {
    if (!dirtyRef.current() || window.confirm(__('Leave this page? Your unsaved changes will be lost.'))) {
      onClose();
    }
  }

  // On the body, so no table cell or card clips it.
  return createPortal(
    <Modal labelledBy={titleId} onClose={close} className={sheet ? sheetClass : dialogClass}>
      <div className="flex items-start gap-3 border-b border-border px-6 py-5">
        {/* A heading size in every style, so the title outranks the form's section headings. */}
        <ModalTitle id={titleId} className="min-w-0 truncate text-lg leading-7 font-semibold">
          {title}
        </ModalTitle>
        <Button variant="ghost" size="icon-sm" aria-label={__('Close')} className="ms-auto size-[30px] shrink-0 text-muted-foreground" onClick={close}>
          <X aria-hidden="true" strokeWidth={1.75} className="size-4" />
        </Button>
      </div>
      {form === null ? (
        // The body and footer of the form to come, so the sheet or dialog keeps its parts where they will be.
        <>
          <div aria-busy="true" className="min-h-0 flex-1 space-y-5 overflow-hidden p-6">
            <span className="sr-only">{__('Loading…')}</span>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} aria-hidden="true" className="space-y-2">
                <span data-slot="skeleton" className="cn-skeleton block h-3.5 w-24" />
                <span data-slot="skeleton" className="cn-skeleton block h-8 w-full" />
              </div>
            ))}
          </div>
          <ModalFooter className="border-t border-border px-6 py-4">
            <Button variant="outline" onClick={close}>
              {__('Cancel')}
            </Button>
            <Button disabled>{__('Update :resource', { resource: singularLabel })}</Button>
          </ModalFooter>
        </>
      ) : (
        <EditForm uriKey={uriKey} singularLabel={singularLabel} id={id} form={form} dirtyRef={dirtyRef} onCancel={close} onClose={onClose} />
      )}
    </Modal>,
    document.body,
  );
}

interface EditFormProps {
  uriKey: string;
  singularLabel: string;
  id: string | number;
  form: FormPayload;
  /** Where the form puts its dirty flag, for the surface's close. */
  dirtyRef: RefObject<() => boolean>;
  /** Cancel: asks first while the form holds unsaved changes. */
  onCancel: () => void;
  onClose: () => void;
}

function EditForm({ uriKey, singularLabel, id, form, dirtyRef, onCancel, onClose }: EditFormProps) {
  const { __ } = useTranslation();
  const { auth } = useLathe();
  const formRef = useRef<HTMLFormElement>(null);
  const idPrefix = `edit-${uriKey}`;
  // drafts: false, so the overlay neither restores nor clears a draft of the page's own form; its
  // error summary says a 422, so no toast covers its footer.
  const record = useRecordForm({ resource: { uriKey, label: singularLabel, singularLabel, abilities: { create: false } }, mode: 'update', id, form, drafts: false, invalidToast: false }, () => {
    // The URL stays: the save's redirect is not followed, and the page behind reloads in place.
    onClose();
    toast.success(__(':resource updated.', { resource: singularLabel }));
    router.reload();
  });
  useLeaveGuard(record.isDirty);

  useLayoutEffect(() => {
    dirtyRef.current = record.isDirty;
  }, [dirtyRef, record.isDirty]);

  // A refused save focuses the first field it marked, once per save, as the edit page does.
  useEffect(() => {
    if (record.failures > 0) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [record.failures]);

  return (
    <>
      <form
        ref={formRef}
        // The page form's mark, so a style's phone rules size the overlay's controls as they do the page's.
        data-lathe-form
        noValidate
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          // A portal still bubbles through the React tree, which may hold a form of the page's.
          event.stopPropagation();
          void record.submit();
        }}
      >
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
          <ErrorSummary errors={record.errors} fields={record.payload.fields} idPrefix={idPrefix} />
          <FormFields uriKey={uriKey} mode="update" id={id} record={record} idPrefix={idPrefix} bare />
        </div>
        <ModalFooter className="border-t border-border px-6 py-4">
          <Button variant="outline" onClick={onCancel}>
            {__('Cancel')}
          </Button>
          <Button type="submit" disabled={record.busy || record.uploading}>
            {record.uploading ? __('Uploading…') : __('Update :resource', { resource: singularLabel })}
          </Button>
        </ModalFooter>
      </form>
      {/* Outside the sheet's panel, whose slide would hold their fixed box. */}
      {createPortal(
        <>
          {record.conflict ? (
            <ConflictDialog
              onRefresh={() => {
                // The Update button that opened the question was disabled by the save, so the focus goes to the first field.
                void record.refresh().then(() => {
                  formRef.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, [role=combobox]')?.focus();
                });
              }}
              onOverride={record.override}
              onClose={record.cancelConflict}
            />
          ) : null}
          {record.reauth === null ? null : (
            <ReauthModal
              email={auth?.user?.email ?? ''}
              onSignedIn={record.resume}
              onOtherUser={() => {
                record.cancelReauth();
                onClose();
                router.reload();
              }}
              onClose={record.cancelReauth}
            />
          )}
        </>,
        document.body,
      )}
    </>
  );
}
