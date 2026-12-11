import { createContext } from 'react';

/** The record a form edits: its Resource, whether it creates or updates, and its id. */
export interface FormRecord {
  uriKey: string;
  mode: 'create' | 'update' | 'replicate';
  id: string | number | null;
}

/** Set by a form's fields, so a field reads its own form's record even when the page is a list. */
export const FormRecordContext = createContext<FormRecord | null>(null);
