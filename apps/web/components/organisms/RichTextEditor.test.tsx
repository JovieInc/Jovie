import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from './RichTextEditor';

Object.defineProperty(Range.prototype, 'getClientRects', {
  value: () => [],
});
Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
  value: () => new DOMRect(0, 0, 0, 0),
});

const content = {
  type: 'doc' as const,
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Opening beat' }],
    },
  ],
};

describe('RichTextEditor', () => {
  it('shows formatting only for focused text selections and passes the selected text to Ask Jovie', async () => {
    const onAskJovie = vi.fn();
    render(
      <RichTextEditor
        content={content}
        onChange={vi.fn()}
        ariaLabel='Document Body'
        statusLabel='Saved'
        onAskJovie={onAskJovie}
      />
    );

    const body = screen.getByLabelText('Document Body');
    const editor = (body as HTMLElement & { editor: Editor }).editor;
    const toolbar = () =>
      screen.queryByRole('toolbar', { name: 'Text Formatting' });
    expect(toolbar()).not.toBeInTheDocument();
    act(() => body.focus());
    expect(toolbar()).not.toBeInTheDocument();
    act(() => {
      editor.commands.setTextSelection({ from: 1, to: 8 });
    });

    expect(toolbar()).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Ask Jovie' }));
    expect(onAskJovie).toHaveBeenCalledWith('Opening');
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(body.querySelector('strong')).toHaveTextContent('Opening');

    act(() => body.blur());
    await waitFor(() => expect(toolbar()).not.toBeInTheDocument());
    expect(screen.getByText('Saved')).toBeVisible();
  });

  it('keeps recovery visible and keyboard-operable', () => {
    const onRetry = vi.fn();
    render(
      <RichTextEditor
        content={content}
        onChange={vi.fn()}
        ariaLabel='Document Body'
        statusLabel='Not saved'
        statusTone='error'
        statusAction={{ label: 'Retry', onClick: onRetry }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('opens the slash menu on an empty line, supports keyboard commands, and dismisses on Escape', () => {
    render(
      <RichTextEditor
        content={{ type: 'doc' }}
        onChange={vi.fn()}
        ariaLabel='Document Body'
      />
    );
    const body = screen.getByLabelText('Document Body');
    const { editor } = body as HTMLElement & { editor: Editor };
    const typeSlash = () =>
      act(() => {
        const { view } = editor;
        const { from, to } = view.state.selection;
        view.someProp('handleTextInput', handler =>
          handler(view, from, to, '/', () => view.state.tr.insertText('/'))
        );
      });

    act(() => {
      body.focus();
      editor.commands.setTextSelection(1);
    });
    typeSlash();
    expect(screen.getByRole('listbox', { name: 'Insert Block' })).toBeVisible();
    expect(
      screen.getByRole('option', { name: 'Heading 1', selected: true })
    ).toBeVisible();
    fireEvent.keyDown(body, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(body).toHaveTextContent('/');
    typeSlash();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    act(() => {
      editor.commands.clearContent();
      editor.commands.setTextSelection(1);
    });
    typeSlash();
    fireEvent.keyDown(body, { key: 'ArrowDown' });
    expect(
      screen.getByRole('option', { name: 'Heading 2', selected: true })
    ).toBeVisible();
    fireEvent.keyDown(body, { key: 'Enter' });
    expect(body.querySelector('h2')).toBeInTheDocument();
    expect(body).not.toHaveTextContent('/');
  });

  it('pastes Markdown as schema-compatible blocks and marks', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={{ type: 'doc' }}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );
    const body = screen.getByLabelText('Document Body');
    const markdown =
      '# Heading\n\n- Bullet\n\n1. Ordered\n\n[] Check **this**\n\n> Quote';
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: {
        getData: (type: string) => (type === 'text/plain' ? markdown : ''),
      },
    });
    fireEvent(body, event);
    expect(body.querySelector('h1')).toHaveTextContent('Heading');
    expect(body.querySelector('ul')).toHaveTextContent('Bullet');
    expect(body.querySelector('ol')).toHaveTextContent('Ordered');
    expect(body.querySelector('[data-type="taskList"]')).toHaveTextContent(
      'Check this'
    );
    expect(body.querySelector('blockquote')).toHaveTextContent('Quote');
    expect(body.querySelector('strong')).toHaveTextContent('this');
    expect(onChange).toHaveBeenCalled();
  });

  it('synchronizes external document changes without emitting a local edit', async () => {
    const onChange = vi.fn();
    const view = render(
      <RichTextEditor
        content={content}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );
    const replacement = {
      type: 'doc' as const,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Second document' }],
        },
      ],
    };
    onChange.mockClear();

    view.rerender(
      <RichTextEditor
        content={replacement}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );

    await waitFor(() =>
      expect(screen.getByLabelText('Document Body')).toHaveTextContent(
        'Second document'
      )
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not expose an underline shortcut outside the shared schema', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={content}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );
    onChange.mockClear();

    fireEvent.keyDown(screen.getByLabelText('Document Body'), {
      key: 'u',
      metaKey: true,
    });

    expect(onChange).not.toHaveBeenCalled();
  });
});
