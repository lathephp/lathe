import { useTranslation } from '@lathephp/core';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FieldError } from '../../components/FieldError';
import { Button } from '../../components/ui/Button';
import { FilePicker } from '../../components/ui/FilePicker';
import type { FormFieldProps } from '../registry';
import { RepeaterPathContext } from '../repeater/errors';
import { asFile, type FileData } from './file';
import { acceptAttribute } from './Uploader';
import { useChunkedUpload } from './useChunkedUpload';

/**
 * The form control of a multiple image field: each photo as a thumbnail with a Remove control,
 * and a picker that adds one photo at a time through the chunked uploader up to `maxFiles`.
 * The value is the whole list in order: a photo the record holds as its file object, a new
 * upload as its upload id. `media` draws a photo.
 */
export function MultiImageControl({
  field,
  value,
  onChange,
  id,
  describedBy,
  invalid,
  disabled,
  media,
}: Pick<FormFieldProps, 'field' | 'value' | 'onChange' | 'id' | 'describedBy' | 'invalid' | 'disabled'> & {
  media: (file: FileData) => React.ReactNode;
}) {
  const { __ } = useTranslation();
  // Inside a repeater row the upload names its scoped key, such as items.0.photos.
  const row = useContext(RepeaterPathContext);
  const list: unknown[] = Array.isArray(value) ? value : [];
  // An upload that ends while another is pending adds to the list as it stands, not as this render saw it.
  const latest = useRef(list);
  const [uploading, setUploading] = useState<string[]>([]);
  const [pending, setPending] = useState<Record<string, FileData>>({});
  const urls = useRef<string[]>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const upload = useChunkedUpload(field, row === '' ? field.attribute : `${row}.${field.attribute}`, () => undefined);
  const max = typeof field.maxFiles === 'number' ? field.maxFiles : Number.POSITIVE_INFINITY;
  const full = list.length + uploading.length >= max;

  useLayoutEffect(() => {
    latest.current = Array.isArray(value) ? value : [];
  }, [value]);

  useEffect(
    () => () => {
      urls.current.forEach((url) => {
        URL.revokeObjectURL(url);
      });
    },
    [],
  );

  function commit(next: unknown[]) {
    latest.current = next;
    onChange(next);
  }

  async function addOne(file: File) {
    const uploadId = await upload.add(file);

    if (uploadId !== null) {
      const url = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;

      if (url !== null) {
        urls.current.push(url);
      }

      setPending((current) => ({ ...current, [uploadId]: { path: uploadId, name: file.name, size: file.size, preview: url, thumbnail: url, downloadable: false } }));
      commit([...latest.current, uploadId]);
    }

    setUploading((current) => current.filter((name) => name !== file.name));
  }

  function pick(file: File) {
    setUploading((current) => [...current, file.name]);
    // One upload at a time, so the ids join the list in the order the files were picked.
    queue.current = queue.current.then(() => addOne(file));
  }

  return (
    <div role="group" aria-describedby={describedBy} className="flex flex-col gap-2">
      {list.length === 0 && uploading.length === 0 ? <span className="text-sm text-muted-foreground">{__('No file')}</span> : null}
      <div className="flex flex-wrap items-start gap-3">
        {list.map((item, at) => {
          const file = typeof item === 'string' ? (pending[item] ?? { path: item, name: item, size: null, preview: null, thumbnail: null, downloadable: false }) : asFile(item);

          if (file === null) {
            return null;
          }

          return (
            <div key={`${String(at)}-${file.path}`} className="flex flex-col items-start gap-1">
              {media(file)}
              {file.preview === null && <span className="text-xs text-muted-foreground">{file.name}</span>}
              {field.deletable !== false && !disabled && (
                <Button
                  variant="link"
                  className="h-auto p-0 text-sm text-destructive"
                  aria-label={__('Remove :item', { item: file.name })}
                  onClick={() => {
                    commit(list.filter((_, index) => index !== at));
                  }}
                >
                  {__('Remove')}
                </Button>
              )}
            </div>
          );
        })}
        {uploading.map((name, at) => (
          <span key={`${String(at)}-${name}`} className="text-xs text-muted-foreground">
            {name}
          </span>
        ))}
      </div>
      <div data-upload-slot="">
        <FilePicker
          id={id}
          accept={acceptAttribute(field.acceptedTypes)}
          title={full ? __(':label may hold at most :count files', { label: field.label, count: String(max) }) : undefined}
          aria-describedby={describedBy}
          aria-invalid={invalid || upload.error !== null || undefined}
          disabled={disabled || full}
          onPick={pick}
          className="self-start aria-[invalid]:border-destructive"
        >
          {__('Upload')}
        </FilePicker>
        {upload.error === null ? null : <FieldError id={`${id}-upload-error`} message={upload.error} />}
      </div>
    </div>
  );
}
