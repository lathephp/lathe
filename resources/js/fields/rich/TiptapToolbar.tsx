import { useTranslation } from '@lathephp/core';
import type { Editor } from '@tiptap/core';
import { Bold, Code, Italic, Link, List, ListOrdered, Minus, Quote, Redo2, Strikethrough, Underline, Undo2, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { FieldError } from '../../components/FieldError';
import { Modal, ModalFooter, ModalHeader, ModalTitle } from '../../components/Modal';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/input';

/** What the toolbar shows when the field names no buttons, as the editor drew it before toolbar(). */
const defaults = ['bold', 'italic', 'bulletList', 'horizontalRule'];

/** A link points only at these; the server's sanitizer keeps the same four. */
const linkProtocols = ['http:', 'https:', 'mailto:', 'tel:'];

/** The trimmed address when it is a web, mail or phone address, else null. A bare `example.test/x` has no scheme, so it is null. */
export function safeHref(text: string): string | null {
  const href = text.trim();

  try {
    return linkProtocols.includes(new URL(href).protocol) ? href : null;
  } catch {
    return null;
  }
}

interface Tool {
  label: string;
  icon: LucideIcon;
  /** Runs the button; the link button opens its dialog instead. */
  run: (editor: Editor) => void;
}

function toolsOf(__: (key: string) => string, openLink: () => void): Record<string, Tool> {
  return {
    bold: { label: __('Bold'), icon: Bold, run: (editor) => editor.chain().focus().toggleBold().run() },
    italic: { label: __('Italic'), icon: Italic, run: (editor) => editor.chain().focus().toggleItalic().run() },
    strike: { label: __('Strike'), icon: Strikethrough, run: (editor) => editor.chain().focus().toggleStrike().run() },
    underline: { label: __('Underline'), icon: Underline, run: (editor) => editor.chain().focus().toggleUnderline().run() },
    link: { label: __('Link'), icon: Link, run: openLink },
    bulletList: { label: __('Bulleted list'), icon: List, run: (editor) => editor.chain().focus().toggleBulletList().run() },
    orderedList: { label: __('Numbered list'), icon: ListOrdered, run: (editor) => editor.chain().focus().toggleOrderedList().run() },
    blockquote: { label: __('Quote'), icon: Quote, run: (editor) => editor.chain().focus().toggleBlockquote().run() },
    codeBlock: { label: __('Code block'), icon: Code, run: (editor) => editor.chain().focus().toggleCodeBlock().run() },
    horizontalRule: { label: __('Horizontal rule'), icon: Minus, run: (editor) => editor.chain().focus().setHorizontalRule().run() },
    undo: { label: __('Undo'), icon: Undo2, run: (editor) => editor.chain().focus().undo().run() },
    redo: { label: __('Redo'), icon: Redo2, run: (editor) => editor.chain().focus().redo().run() },
  };
}

/**
 * The small dialog of the Link button. It is no <form>: the editor sits inside the record's form, so
 * Enter in the input applies the link itself and stops there, and every button is type="button".
 */
function LinkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const { __ } = useTranslation();
  const id = useId();
  const current = editor.getAttributes('link').href as string | undefined;
  const [address, setAddress] = useState(current ?? '');
  const [refused, setRefused] = useState(false);

  function apply() {
    const href = safeHref(address);

    if (href === null) {
      setRefused(true);

      return;
    }

    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    onClose();
  }

  return (
    <Modal labelledBy={`${id}-title`} onClose={onClose}>
      <ModalHeader>
        <ModalTitle id={`${id}-title`}>{__('Link')}</ModalTitle>
      </ModalHeader>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-address`} className="text-sm font-medium">
          {__('Web address')}
        </label>
        <Input
          id={`${id}-address`}
          value={address}
          aria-invalid={refused || undefined}
          aria-describedby={refused ? `${id}-error` : undefined}
          onChange={(event) => {
            setAddress(event.target.value);
            setRefused(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.stopPropagation();
              apply();
            }
          }}
        />
        <FieldError id={`${id}-error`} message={refused ? __('Enter a web address, such as https://example.test') : undefined} />
      </div>
      <ModalFooter>
        {current !== undefined && (
          <Button
            variant="outline"
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run();
              onClose();
            }}
          >
            {__('Remove link')}
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          {__('Cancel')}
        </Button>
        <Button onClick={apply}>{__('Apply')}</Button>
      </ModalFooter>
    </Modal>
  );
}

/** The buttons a field asks for, in its order, over the editor; Link opens its dialog. */
export function TiptapToolbar({ editor, buttons, disabled }: { editor: Editor; buttons: readonly string[] | null; disabled: boolean }) {
  const { __ } = useTranslation();
  const [linking, setLinking] = useState(false);
  const tools = toolsOf(__, () => {
    setLinking(true);
  });

  return (
    <div role="toolbar" aria-label={__('Formatting')} className="flex h-[38px] items-center gap-0.5 border-b border-border bg-muted px-1.5">
      {(buttons ?? defaults).map((name) => {
        const tool = tools[name];

        return tool === undefined ? null : (
          <Button
            key={name}
            variant="ghost"
            size="icon-sm"
            aria-label={tool.label}
            title={tool.label}
            disabled={disabled}
            className="size-7 rounded-(--lathe-control-radius) text-muted-foreground hover:bg-card hover:text-foreground"
            onClick={() => {
              tool.run(editor);
            }}
          >
            <tool.icon aria-hidden="true" className="size-4" />
          </Button>
        );
      })}
      {linking && (
        <LinkDialog
          editor={editor}
          onClose={() => {
            setLinking(false);
          }}
        />
      )}
    </div>
  );
}
