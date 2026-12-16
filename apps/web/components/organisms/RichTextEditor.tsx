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
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import {
  Bold,
  Code2,
  Ellipsis,
  Heading,
  Italic,
  Link2,
  List,
} from 'lucide-react';
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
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
    middleware: [
      offset(8),
      flip(),
      shift({ padding: 8, boundary: editor.view.dom }),
      hide(),
    ],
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
  const [openPanel, setOpenPanel] = useState<
    'style' | 'list' | 'link' | 'more' | null
  >(null);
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
    setOpenPanel(null);
  }

  const changePanel = (panel: NonNullable<typeof openPanel>) =>
    setOpenPanel(current => (current === panel ? null : panel));
  const run = (command: () => boolean) => {
    command();
    setOpenPanel(null);
  };
  const actions = {
    style: [
      {
        label: 'Paragraph',
        active: editor.isActive('paragraph'),
        apply: () => editor.chain().focus().setParagraph().run(),
      },
      {
        label: 'Heading 1',
        active: editor.isActive('heading', { level: 1 }),
        apply: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        label: 'Heading 2',
        active: editor.isActive('heading', { level: 2 }),
        apply: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        label: 'Heading 3',
        active: editor.isActive('heading', { level: 3 }),
        apply: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
      },
    ],
    list: [
      {
        label: 'Bullet list',
        active: editor.isActive('bulletList'),
        apply: () => editor.chain().focus().toggleBulletList().run(),
      },
      {
        label: 'Numbered list',
        active: editor.isActive('orderedList'),
        apply: () => editor.chain().focus().toggleOrderedList().run(),
      },
      {
        label: 'Task list',
        active: editor.isActive('taskList'),
        apply: () => editor.chain().focus().toggleTaskList().run(),
      },
    ],
    more: [
      {
        label: 'Strikethrough',
        active: editor.isActive('strike'),
        apply: () => editor.chain().focus().toggleStrike().run(),
      },
      {
        label: 'Block quote',
        active: editor.isActive('blockquote'),
        apply: () => editor.chain().focus().toggleBlockquote().run(),
      },
      {
        label: 'Code block',
        active: editor.isActive('codeBlock'),
        apply: () => editor.chain().focus().toggleCodeBlock().run(),
      },
    ],
  };

  function navigateToolbar(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(
      event.currentTarget
        .closest('[role="toolbar"]')
        ?.querySelectorAll('button') ?? []
    );
    const active = buttons.indexOf(event.currentTarget);
    if (active < 0) return;
    event.preventDefault();
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? buttons.length - 1
          : (active + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) %
            buttons.length;
    buttons[next]?.focus();
  }

  return (
    <EditorPopup editor={editor} placement='top'>
      <div
        role='toolbar'
        aria-label='Text Formatting'
        className='flex flex-wrap items-center gap-0.5'
      >
        {[
          { name: 'Text style', icon: Heading, panel: 'style' as const },
          { name: 'List style', icon: List, panel: 'list' as const },
          {
            name: 'Bold',
            icon: Bold,
            mark: 'bold',
            apply: () => editor.chain().focus().toggleBold().run(),
          },
          {
            name: 'Italic',
            icon: Italic,
            mark: 'italic',
            apply: () => editor.chain().focus().toggleItalic().run(),
          },
          {
            name: 'Inline code',
            icon: Code2,
            mark: 'code',
            apply: () => editor.chain().focus().toggleCode().run(),
          },
          { name: 'Link', icon: Link2, panel: 'link' as const },
          { name: 'More formatting', icon: Ellipsis, panel: 'more' as const },
        ].map(({ name, icon: Icon, panel, mark, apply }) => (
          <Button
            key={name}
            type='button'
            size='icon'
            variant='ghost'
            className='size-8 before:content-none [@media(pointer:coarse)]:size-11'
            aria-label={name}
            aria-pressed={mark ? editor.isActive(mark) : undefined}
            aria-expanded={panel ? openPanel === panel : undefined}
            onKeyDown={navigateToolbar}
            onMouseDown={event => event.preventDefault()}
            onClick={() => {
              if (panel) {
                setLinkError(false);
                changePanel(panel);
              } else if (apply) {
                run(apply);
              }
            }}
          >
            <Icon aria-hidden='true' className='size-4' />
          </Button>
        ))}
        {onAskJovie && (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            onKeyDown={navigateToolbar}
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
      {openPanel && openPanel !== 'link' ? (
        <fieldset
          aria-label={`${openPanel} formatting`}
          className='flex flex-wrap gap-0.5 border-t border-subtle pt-1'
        >
          {actions[openPanel].map(({ label, active, apply }) => (
            <Button
              key={label}
              type='button'
              size='sm'
              variant='ghost'
              aria-pressed={active}
              onMouseDown={event => event.preventDefault()}
              onClick={() => run(apply)}
            >
              {label}
            </Button>
          ))}
        </fieldset>
      ) : null}
      {openPanel === 'link' && (
        <form
          data-editor-link=''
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
                setOpenPanel(null);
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
