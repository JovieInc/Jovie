'use client';

import {
  autoUpdate,
  flip,
  hide,
  offset,
  shift,
  useFloating,
} from '@floating-ui/react';
import { Button, Input } from '@jovie/ui';
import { type Editor, posToDOMRect } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import { Markdown } from '@tiptap/markdown';
import { TextSelection } from '@tiptap/pm/state';
import { useEditor } from '@tiptap/react';
import { Bold, Heading, Italic, Link2 } from 'lucide-react';
import {
  type CSSProperties,
  type FormEvent,
  forwardRef,
  type ReactNode,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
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
import {
  InteractiveEntityMention,
  type MentionCatalog,
  MentionEditorContent,
} from '@/lib/rich-text/mention-editor';
import { cn } from '@/lib/utils';
import styles from './RichTextEditor.module.css';

export interface RichTextEditorSelection {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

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
  readonly className?: string;
  readonly onFocus?: () => void;
  readonly mentions?: MentionCatalog;
  readonly onAskJovie?: (selection: RichTextEditorSelection) => void;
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
    className,
    onFocus,
    onAskJovie,
    mentions,
  },
  ref
) {
  const [, refreshControls] = useReducer(value => value + 1, 0);
  const [focused, setFocused] = useState(false);
  const [activeBlock, setActiveBlock] = useState(0);
  const [dismissedSlash, setDismissedSlash] = useState<number | null>(null);
  const blockMenuId = useId();
  const editorRoot = useRef<HTMLDivElement>(null);
  const editor: Editor | null = useEditor({
    extensions: [
      ...createRichTextExtensions(InteractiveEntityMention),
      Markdown,
      Placeholder.configure({ placeholder }),
    ],
    content,
    editable: !readOnly,
    immediatelyRender: false,
    onUpdate: ({ editor: currentEditor }) => {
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
        class: `${styles.editor} focus-visible:bg-[color-mix(in_oklab,var(--linear-border-focus)_10%,transparent)]`,
        'aria-label': ariaLabel,
        role: 'textbox',
        'aria-multiline': 'true',
        spellcheck: 'true',
        style: 'box-shadow: none',
      },
    },
  });

  useEffect(() => {
    if (editor && editor.isEditable === readOnly)
      editor.setEditable(!readOnly, false);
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
    !selection.empty;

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

  return (
    <div
      ref={editorRoot}
      className={cn(
        'rounded-lg border border-subtle bg-surface-1 focus-within:border-default',
        className
      )}
      style={{ '--editor-min-height': minHeight } as CSSProperties}
    >
      <MentionEditorContent editor={editor} catalog={mentions} />
      {(statusLabel || statusAction) && (
        <div
          aria-live='polite'
          className='flex min-h-9 items-center justify-end gap-2 border-t border-subtle px-3 text-xs text-secondary-token'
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

function EditorPopup({
  editor,
  placement,
  children,
}: Readonly<{
  editor: Editor;
  placement: 'top' | 'bottom-start';
  children: ReactNode;
}>) {
  const { refs, floatingStyles, middlewareData } = useFloating({
    placement,
    strategy: 'fixed',
    middleware: [offset(8), flip(), shift({ padding: 8 }), hide()],
    whileElementsMounted: autoUpdate,
  });
  const { from, to } = editor.state.selection;
  const { setPositionReference, setFloating } = refs;

  useLayoutEffect(() => {
    const view = editor.view;
    setPositionReference({
      contextElement: view.dom,
      getBoundingClientRect: () => posToDOMRect(view, from, to),
    });
  }, [editor, from, to, setPositionReference]);

  return (
    <div
      ref={setFloating}
      data-editor-popup=''
      className='z-popover max-w-full rounded-lg border border-subtle bg-surface-1 p-1 shadow-md'
      style={{
        ...floatingStyles,
        visibility: middlewareData.hide?.referenceHidden ? 'hidden' : undefined,
      }}
    >
      {children}
    </div>
  );
}

function SelectionToolbar({
  editor,
  onAskJovie,
}: Readonly<{
  editor: Editor;
  onAskJovie?: (selection: RichTextEditorSelection) => void;
}>) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkError, setLinkError] = useState(false);

  function saveLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const href = String(
      new FormData(event.currentTarget).get('href') ?? ''
    ).trim();
    if (href) {
      try {
        if (!['http:', 'https:', 'mailto:'].includes(new URL(href).protocol)) {
          setLinkError(true);
          return;
        }
      } catch {
        setLinkError(true);
        return;
      }
      editor.chain().focus().setLink({ href }).run();
    } else {
      editor.chain().focus().unsetLink().run();
    }
    setLinkOpen(false);
  }

  const controls = [
    {
      name: 'Bold',
      icon: Bold,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      name: 'Italic',
      icon: Italic,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      name: 'Link',
      icon: Link2,
      active: editor.isActive('link'),
      run: () => {
        setLinkError(false);
        setLinkOpen(value => !value);
      },
    },
    {
      name: 'Heading',
      icon: Heading,
      active: editor.isActive('heading', { level: 2 }),
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
  ];

  return (
    <EditorPopup editor={editor} placement='top'>
      <div
        role='toolbar'
        aria-label='Text Formatting'
        className='flex items-center gap-0.5'
      >
        {controls.map(({ name, icon: Icon, active, run }) => (
          <Button
            key={name}
            type='button'
            size='icon'
            variant='ghost'
            aria-label={name}
            aria-pressed={active}
            onMouseDown={event => event.preventDefault()}
            onClick={run}
          >
            <Icon aria-hidden='true' className='size-4' />
          </Button>
        ))}
        {onAskJovie && (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              const { from, to } = editor.state.selection;
              const text = editor.state.doc.textBetween(from, to, '\n');
              if (text.trim()) onAskJovie({ from, to, text });
            }}
          >
            Ask Jovie
          </Button>
        )}
      </div>
      {linkOpen && (
        <form
          className='flex flex-wrap items-center gap-1 p-1'
          onSubmit={saveLink}
        >
          <Input
            ref={focusLinkInput}
            inputSize='sm'
            name='href'
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                setLinkOpen(false);
                editor.commands.focus();
              }
            }}
            aria-label='Link URL'
            aria-invalid={linkError}
            defaultValue={editor.getAttributes('link').href ?? ''}
            placeholder='https://'
            className='min-w-0 flex-1'
          />
          <Button type='submit' size='sm' variant='ghost'>
            Apply
          </Button>
          {linkError && (
            <span role='alert' className='w-full px-2 text-xs text-error'>
              Enter an HTTP, HTTPS, or email link.
            </span>
          )}
        </form>
      )}
    </EditorPopup>
  );
}

function focusLinkInput(input: HTMLInputElement | null) {
  input?.focus();
}
