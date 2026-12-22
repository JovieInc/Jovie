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
import { Bold, Heading, Italic, Link2 } from 'lucide-react';
import {
  type FormEvent,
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

export function SelectionToolbar({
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
