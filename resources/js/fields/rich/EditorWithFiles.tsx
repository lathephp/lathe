import { useId, type ComponentType } from 'react';
import { FieldError } from '../../components/FieldError';
import type { FormFieldProps } from '../registry';
import { useEditorUploads } from './useEditorUploads';

export type ImageEditor = ComponentType<FormFieldProps & { uploadImage?: (file: File) => Promise<string> }>;

/** An editor of a field with files: it uploads images, and an upload the server refuses says why under it. */
export function EditorWithFiles({ editor: Editor, ...props }: FormFieldProps & { editor: ImageEditor }) {
  const errorId = useId();
  const { uploadImage, error } = useEditorUploads(props.field);

  return (
    <>
      <Editor {...props} uploadImage={uploadImage} />
      {error !== null && <FieldError id={errorId} message={error} />}
    </>
  );
}
