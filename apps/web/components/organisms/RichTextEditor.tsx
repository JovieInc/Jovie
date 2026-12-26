'use client';

import { Button } from '@jovie/ui';
import type { Editor } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import { Markdown } from '@tiptap/markdown';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  type CSSProperties,
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { RichTextDocument } from '@/lib/rich-text/document';
import {
  blockOptions,
  getSlashPosition,
  pasteMarkdown,
} from '@/lib/rich-text/editor-commands';
import { createRichTextExtensions } from '@/lib/rich-text/extensions';
import { cn } from '@/lib/utils';
import styles from './RichTextEditor.module.css';
import {
  EditorPopup,
  type RichTextEditorSelection,
  SelectionToolbar,
} from './RichTextSelectionToolbar';

export type { RichTextEditorSelection } from './RichTextSelectionToolbar';

export interface RichTextEditorHandle {
  readonly focus: () => void;
}

export interface RichTextEditorChange {
  readonly content: RichTextDocument;
  readonly plainText: string;
}

export interface RichTextEditorProps {
  readonly content: RichTextDocument;
  readonly onChange: (change: RichTextEditorChange) => void;
  readonly ariaLabel: string;
  readonly placeholder?: string;
  readonly statusLabel?: string;
  readonly statusTone?: 'neutral' | 'pending' | 'success' | 'error';
  readonly statusAction?: Readonly<{
    label: string;
    onClick: () => void;
  }>;
  readonly readOnly?: boolean;
  readonly minHeight?: string;
  /** `page` drops the card chrome so the text sits flush with its container. */
  readonly surface?: 'card' | 'page';
  readonly className?: string;
  readonly onFocus?: () => void;
  readonly onAskJovie?: (selection: RichTextEditorSelection) => void;
}

// Tiptap's TrailingNode plugin can append an empty paragraph on a caret
// transaction. Do not treat that exact normalizer as a revision, but keep
// other appended changes (including those with an unchanged root).
function isCaretOnlyNormalization(
  root: Transaction,
  appended: readonly Transaction[]
): boolean {
  if (root.docChanged) return false;
  if (!root.selectionSet && !root.getMeta('focus') && !root.getMeta('blur')) {
    return false;
  }
  const changes = appended.filter(transaction => transaction.docChanged);
  const change = changes[0];
  if (changes.length !== 1 || !change || change.steps.length !== 1)
    return false;

  const previous = root.doc;
  const next = change.doc;
  const tail = next.lastChild;
  return Boolean(
    tail?.type.name === 'paragraph' &&
      tail.eq(tail.type.create()) &&
      previous.lastChild?.type !== tail.type &&
      next.childCount === previous.childCount + 1 &&
      previous.content.eq(next.content.cut(0, previous.content.size))
  );
}

export const RichTextEditor = forwardRef<
  RichTextEditorHandle,
  RichTextEditorProps
>(function RichTextEditor(
  {
    content,
    onChange,
    ariaLabel,
    placeholder = 'Start writing…',
    statusLabel = '',
    statusTone = 'neutral',
    statusAction,
    readOnly = false,
    minHeight = '16rem',
    surface = 'card',
    className,
    onFocus,
    onAskJovie,
  },
  ref
) {
  const [, refreshControls] = useReducer(value => value + 1, 0);
  const [focused, setFocused] = useState(false);
  const [activeBlock, setActiveBlock] = useState(0);
  const [dismissedSlash, setDismissedSlash] = useState<number | null>(null);
  const [dismissedFormatting, setDismissedFormatting] = useState<string | null>(
    null
  );
  const blockMenuId = useId();
  const editorRoot = useRef<HTMLDivElement>(null);
  const editor: Editor | null = useEditor({
    extensions: [
      ...createRichTextExtensions(),
      Markdown,
      Placeholder.configure({ placeholder }),
    ],
    content,
    editable: !readOnly,
    immediatelyRender: false,
    onUpdate: ({
      editor: currentEditor,
      transaction,
      appendedTransactions,
    }) => {
      if (isCaretOnlyNormalization(transaction, appendedTransactions)) return;
      onChange({
        content: currentEditor.getJSON() as RichTextDocument,
        plainText: currentEditor.getText(),
      });
    },
    onTransaction: ({ editor: currentEditor }) => {
      if (getSlashPosition(currentEditor) === null) {
        setDismissedSlash(null);
        setActiveBlock(0);
      }
      const { from, to } = currentEditor.state.selection;
      setDismissedFormatting(value =>
        value === `${from}:${to}` ? value : null
      );
      refreshControls();
    },
    onFocus,
    editorProps: {
      handleKeyDown: (view, event): boolean => {
        const slash = getSlashPosition(view);
        if (
          !editor ||
          readOnly ||
          slash === null ||
          dismissedSlash === slash ||
          event.isComposing
        ) {
          return false;
        }

        switch (event.key) {
          case 'ArrowDown':
            setActiveBlock(index => (index + 1) % blockOptions.length);
            return true;
          case 'ArrowUp':
            setActiveBlock(
              index => (index + blockOptions.length - 1) % blockOptions.length
            );
            return true;
          case 'Enter':
            blockOptions[activeBlock]?.apply(editor);
            return true;
          case 'Escape':
            setDismissedSlash(slash);
            return true;
          default:
            return false;
        }
      },
      handlePaste: (_view, event): boolean =>
        Boolean(editor && !readOnly && pasteMarkdown(editor, event)),
      attributes: {
        class: cn(
          styles.editor,
          surface === 'page'
            ? styles.page
            : 'focus-visible:bg-[color-mix(in_oklab,var(--linear-border-focus)_10%,transparent)]'
        ),
        'aria-label': ariaLabel,
        role: 'textbox',
        'aria-multiline': 'true',
        spellcheck: 'true',
        ...(surface === 'card' ? { style: 'box-shadow: none' } : {}),
      },
    },
  });

  useEffect(() => {
    editor?.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  useEffect(() => {
    if (
      !editor ||
      JSON.stringify(editor.getJSON()) === JSON.stringify(content)
    ) {
      return;
    }
    editor.commands.setContent(content, { emitUpdate: false });
    refreshControls();
  }, [content, editor]);

  useImperativeHandle(ref, () => ({ focus: () => editor?.commands.focus() }), [
    editor,
  ]);

  useEffect(() => {
    const root = editorRoot.current;
    if (!root) return;

    const enter = (event: FocusEvent) => {
      setFocused(
        event.target instanceof HTMLElement &&
          Boolean(event.target.closest('.tiptap, [data-editor-popup]'))
      );
    };
    const leave = (event: FocusEvent) => {
      if (
        event.relatedTarget instanceof Node &&
        root.contains(event.relatedTarget)
      )
        return;
      setFocused(false);
      setActiveBlock(0);
      setDismissedFormatting(null);
    };
    root.addEventListener('focusin', enter);
    root.addEventListener('focusout', leave);
    return () => {
      root.removeEventListener('focusin', enter);
      root.removeEventListener('focusout', leave);
    };
  }, []);

  const slash = editor ? getSlashPosition(editor) : null;
  const showBlocks =
    focused && !readOnly && slash !== null && dismissedSlash !== slash;
  const selection = editor?.state.selection;
  const showFormatting =
    focused &&
    !readOnly &&
    selection instanceof TextSelection &&
    !selection.empty &&
    dismissedFormatting !== `${selection.from}:${selection.to}`;

  useEffect(() => {
    const dom = editor?.view.dom;
    if (!dom || !showBlocks) return;
    dom.setAttribute('aria-controls', blockMenuId);
    const optionId = `${blockMenuId}-${activeBlock}`;
    dom.setAttribute('aria-activedescendant', optionId);
    dom.ownerDocument
      .getElementById(optionId)
      ?.scrollIntoView?.({ block: 'nearest' });
    return () => {
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
    };
  }, [activeBlock, blockMenuId, editor, showBlocks]);

  useEffect(() => {
    const root = editorRoot.current;
    if (!root || !editor || !selection || !showFormatting || showBlocks) return;
    const dismiss = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        (event.target instanceof Element &&
          event.target.closest('[data-editor-link]'))
      )
        return;
      event.stopPropagation();
      setDismissedFormatting(`${selection.from}:${selection.to}`);
      editor.view.dom.focus({ preventScroll: true });
    };
    root.addEventListener('keydown', dismiss);
    return () => root.removeEventListener('keydown', dismiss);
  }, [editor, selection, showBlocks, showFormatting]);

  return (
    <div
      ref={editorRoot}
      className={cn(
        surface === 'card' &&
          'rounded-lg border border-subtle bg-surface-1 focus-within:border-default',
        className
      )}
      style={{ '--editor-min-height': minHeight } as CSSProperties}
    >
      <EditorContent editor={editor} />
      {(statusLabel || statusAction) && (
        <div
          aria-live='polite'
          className='flex min-h-9 items-center justify-end gap-2 px-3 text-xs text-secondary-token'
        >
          <span
            aria-hidden='true'
            className={cn(
              'h-1.5 w-1.5 rounded-full bg-tertiary-token',
              statusTone === 'pending' && 'animate-pulse bg-warning',
              statusTone === 'success' && 'bg-success',
              statusTone === 'error' && 'bg-error'
            )}
          />
          <span className='truncate'>{statusLabel}</span>
          {statusAction ? (
            <Button
              type='button'
              size='sm'
              variant='ghost'
              onClick={statusAction.onClick}
              className='h-8 px-2 text-xs'
            >
              {statusAction.label}
            </Button>
          ) : null}
        </div>
      )}
      {editor && showFormatting && (
        <SelectionToolbar editor={editor} onAskJovie={onAskJovie} />
      )}
      {editor && showBlocks && (
        <EditorPopup editor={editor} placement='bottom-start'>
          <div
            id={blockMenuId}
            role='listbox'
            aria-label='Insert Block'
            className='max-h-64 min-w-40 overflow-y-auto'
          >
            {blockOptions.map(({ label, apply }, index) => (
              <Button
                key={label}
                id={`${blockMenuId}-${index}`}
                type='button'
                variant='ghost'
                size='sm'
                role='option'
                aria-selected={activeBlock === index}
                tabIndex={-1}
                className={cn(
                  'flex w-full justify-start',
                  activeBlock === index && 'bg-surface-2'
                )}
                onMouseDown={event => event.preventDefault()}
                onClick={() => apply(editor)}
              >
                {label}
              </Button>
            ))}
          </div>
        </EditorPopup>
      )}
    </div>
  );
});
