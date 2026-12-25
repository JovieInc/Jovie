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
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useState,
} from 'react';

export interface RichTextEditorSelection {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

export function EditorPopup({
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

export function SelectionToolbar({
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
        label: 'Bullet List',
        active: editor.isActive('bulletList'),
        apply: () => editor.chain().focus().toggleBulletList().run(),
      },
      {
        label: 'Numbered List',
        active: editor.isActive('orderedList'),
        apply: () => editor.chain().focus().toggleOrderedList().run(),
      },
      {
        label: 'Task List',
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
        label: 'Block Quote',
        active: editor.isActive('blockquote'),
        apply: () => editor.chain().focus().toggleBlockquote().run(),
      },
      {
        label: 'Code Block',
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
