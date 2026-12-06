'use client';

import { FloatingPortal } from '@floating-ui/react';
import { Button, Input } from '@jovie/ui';
import type { Editor } from '@tiptap/core';
import Placeholder from '@tiptap/extension-placeholder';
import { TextSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import { Bold, Heading2, Italic, Link2 } from 'lucide-react';
import {
  type CSSProperties,
  type FocusEvent,
  forwardRef,
  type ReactNode,
  useEffect,
  useId,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
} from 'react';
import { editorBlocks } from '@/lib/rich-text/block-commands';
import type { RichTextDocument } from '@/lib/rich-text/document';
import { createRichTextExtensions } from '@/lib/rich-text/extensions';
import { pasteMarkdown } from '@/lib/rich-text/markdown-paste';
import { cn } from '@/lib/utils';
import styles from './RichTextEditor.module.css';
import { useRichTextPopover } from './useRichTextPopover';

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
  readonly onAskJovie?: (selection: string) => void;
}

function isSlashSelection(editor: Editor, position: number) {
  const { empty, $from } = editor.state.selection;
  return (
    empty && $from.pos === position + 1 && $from.parent.textContent === '/'
  );
}

function EditorPopover({
  editor,
  kind,
  children,
}: Readonly<{
  editor: Editor;
  kind: 'toolbar' | 'blocks';
  children: ReactNode;
}>) {
  const { floatingStyles, setFloating } = useRichTextPopover(editor, kind);

  return (
    <FloatingPortal>
      <div
        ref={setFloating}
        style={floatingStyles}
        className='z-50 overflow-auto rounded-lg border border-subtle bg-surface-1 p-1 shadow-md'
      >
        {children}
      </div>
    </FloatingPortal>
  );
}

function SelectionToolbar({
  editor,
  onAskJovie,
  toolbarRef,
  onBlur,
}: Readonly<{
  editor: Editor;
  onAskJovie?: (selection: string) => void;
  toolbarRef: React.Ref<HTMLDivElement>;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
}>) {
  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState(false);
  const controls = [
    {
      label: 'Bold',
      active: editor.isActive('bold'),
      icon: Bold,
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: 'Italic',
      active: editor.isActive('italic'),
      icon: Italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: 'Link',
      active: editor.isActive('link'),
      icon: Link2,
      run: () => {
        setLink(editor.getAttributes('link').href ?? '');
        setLinkError(false);
      },
    },
    {
      label: 'Heading',
      active: editor.isActive('heading', { level: 2 }),
      icon: Heading2,
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
  ];

  return (
    <div ref={toolbarRef} role='toolbar' aria-label='Text Formatting'>
      <div className='flex items-center gap-0.5'>
        {controls.map(({ label, active, icon: Icon, run }) => (
          <Button
            key={label}
            type='button'
            size='icon'
            variant={active ? 'secondary' : 'ghost'}
            aria-label={label}
            aria-pressed={active}
            onMouseDown={event => event.preventDefault()}
            onClick={run}
            onBlur={onBlur}
          >
            <Icon className='size-4' />
          </Button>
        ))}
        <Button
          type='button'
          size='sm'
          variant='ghost'
          disabled={!onAskJovie}
          onBlur={onBlur}
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            const { from, to } = editor.state.selection;
            onAskJovie?.(editor.state.doc.textBetween(from, to, '\n'));
          }}
        >
          Ask Jovie
        </Button>
      </div>
      {link !== null ? (
        <form
          className='flex flex-wrap items-center gap-1 p-1'
          onSubmit={event => {
            event.preventDefault();
            const href = link.trim();
            if (href) {
              const url = URL.canParse(href) ? new URL(href) : null;
              if (
                !url ||
                !['http:', 'https:', 'mailto:'].includes(url.protocol)
              ) {
                setLinkError(true);
                return;
              }
            }
            const chain = editor.chain().focus();
            const applied = href
              ? chain.setLink({ href }).run()
              : chain.unsetLink().run();
            setLinkError(!applied);
            if (applied) setLink(null);
          }}
        >
          <Input
            inputSize='sm'
            variant={linkError ? 'error' : 'default'}
            ref={input => input?.focus()}
            aria-label='Link URL'
            aria-invalid={linkError}
            placeholder='https://'
            value={link}
            onBlur={onBlur}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                editor.commands.focus();
                setLink(null);
              }
            }}
            onChange={event => {
              setLink(event.target.value);
              setLinkError(false);
            }}
            className='min-w-0 flex-1'
          />
          <Button type='submit' size='sm' variant='ghost' onBlur={onBlur}>
            Apply
          </Button>
          {linkError ? (
            <span
              role='alert'
              className='basis-full px-2 text-xs text-secondary-token'
            >
              Enter a valid link URL.
            </span>
          ) : null}
        </form>
      ) : null}
    </div>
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
    className,
    onFocus,
    onAskJovie,
  },
  ref
) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [slashPosition, setSlashPosition] = useState<number | null>(null);
  const [activeBlock, setActiveBlock] = useState(0);
  const [focused, setFocused] = useState(false);
  const menuId = useId();
  const [, refreshToolbar] = useReducer(value => value + 1, 0);
  const editor = useEditor({
    extensions: [
      ...createRichTextExtensions(),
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
      if (
        slashPosition !== null &&
        !isSlashSelection(currentEditor, slashPosition)
      ) {
        setSlashPosition(null);
      }
      refreshToolbar();
    },
    onFocus: () => {
      setFocused(true);
      onFocus?.();
    },
    onBlur: ({ event }) => {
      setSlashPosition(null);
      if (!toolbarRef.current?.contains(event.relatedTarget as Node | null))
        setFocused(false);
    },
    editorProps: {
      handleTextInput: (view, from, to, text) => {
        const { $from } = view.state.selection;
        if (
          text !== '/' ||
          from !== to ||
          $from.parent.type.name !== 'paragraph' ||
          $from.parent.content.size
        )
          return false;
        setSlashPosition(from);
        setActiveBlock(0);
        view.dispatch(view.state.tr.insertText('/', from, to));
        return true;
      },
      handleKeyDown: (view, event) => {
        const position = slashPosition;
        if (position === null || event.isComposing || !view.editable)
          return false;
        switch (event.key) {
          case 'ArrowDown':
          case 'ArrowUp': {
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            setActiveBlock(
              index =>
                (index + direction + editorBlocks.length) % editorBlocks.length
            );
            return true;
          }
          case 'Enter':
            applyBlock(activeBlock);
            return true;
          case 'Escape':
            setSlashPosition(null);
            refreshToolbar();
            return true;
          default:
            return false;
        }
      },
      handlePaste: pasteMarkdown,
      attributes: {
        class: `${styles.editor} focus-visible:bg-[color-mix(in_oklab,var(--linear-border-focus)_10%,transparent)]`,
        'aria-label': ariaLabel,
        'aria-multiline': 'true',
        role: 'textbox',
        spellcheck: 'true',
        style: 'box-shadow: none',
      },
    },
  });

  function applyBlock(index: number) {
    const position = slashPosition;
    if (!editor || position === null || !isSlashSelection(editor, position))
      return;
    setSlashPosition(null);
    const chain = editor
      .chain()
      .focus()
      .deleteRange({ from: position, to: position + 1 });
    editorBlocks[index].apply(chain).run();
  }

  const selection = editor?.state.selection;
  const showToolbar =
    focused &&
    !readOnly &&
    selection instanceof TextSelection &&
    !selection.empty;
  const showBlocks = focused && !readOnly && slashPosition !== null;

  useEffect(() => {
    if (!editor) return;
    const element = editor.view.dom;
    if (showBlocks) {
      element.setAttribute('aria-controls', menuId);
      element.setAttribute('aria-activedescendant', `${menuId}-${activeBlock}`);
      document
        .getElementById(`${menuId}-${activeBlock}`)
        ?.scrollIntoView?.({ block: 'nearest' });
    } else {
      element.removeAttribute('aria-controls');
      element.removeAttribute('aria-activedescendant');
    }
  }, [editor, menuId, activeBlock, showBlocks]);

  useEffect(() => {
    if (readOnly) setSlashPosition(null);
    editor?.setEditable(!readOnly);
  }, [editor, readOnly]);

  useEffect(() => {
    if (
      !editor ||
      JSON.stringify(editor.getJSON()) === JSON.stringify(content)
    ) {
      return;
    }
    editor.commands.setContent(content, { emitUpdate: false });
    refreshToolbar();
  }, [content, editor]);

  useImperativeHandle(ref, () => ({ focus: () => editor?.commands.focus() }), [
    editor,
  ]);

  return (
    <div
      className={cn(
        'rounded-lg border border-subtle bg-surface-1 focus-within:border-default',
        className
      )}
      style={{ '--editor-min-height': minHeight } as CSSProperties}
    >
      <EditorContent editor={editor} />
      {editor && showToolbar ? (
        <EditorPopover editor={editor} kind='toolbar'>
          <SelectionToolbar
            editor={editor}
            onAskJovie={onAskJovie}
            toolbarRef={toolbarRef}
            onBlur={event => {
              const target = event.relatedTarget as Node | null;
              if (
                !toolbarRef.current?.contains(target) &&
                !editor.view.dom.contains(target)
              )
                setFocused(false);
            }}
          />
        </EditorPopover>
      ) : null}
      {editor && showBlocks ? (
        <EditorPopover editor={editor} kind='blocks'>
          <div
            id={menuId}
            role='listbox'
            aria-label='Insert Block'
            className='grid min-w-40'
          >
            {editorBlocks.map(({ label }, index) => (
              <Button
                key={label}
                id={`${menuId}-${index}`}
                type='button'
                role='option'
                tabIndex={-1}
                aria-selected={index === activeBlock}
                variant={index === activeBlock ? 'secondary' : 'ghost'}
                size='sm'
                className='justify-start'
                onMouseDown={event => event.preventDefault()}
                onClick={() => applyBlock(index)}
              >
                {label}
              </Button>
            ))}
          </div>
        </EditorPopover>
      ) : null}
      {statusLabel || statusAction ? (
        <div
          aria-live='polite'
          className='flex min-h-9 items-center justify-end gap-2 border-t border-subtle px-2 text-xs text-secondary-token'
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
      ) : null}
    </div>
  );
});
