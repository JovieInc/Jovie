import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  it('reveals formatting for a selection and quotes the selected range to Jovie', () => {
    const onAskJovie = vi.fn();
    render(
      <RichTextEditor
        content={content}
        onChange={vi.fn()}
        onAskJovie={onAskJovie}
        ariaLabel='Document Body'
        statusLabel='Saved'
        statusTone='success'
      />
    );

    const body = screen.getByRole('textbox', { name: 'Document Body' });
    expect(body).toHaveTextContent('Opening beat');
    expect(screen.getByText('Saved')).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

    const editor = focusEditor(body);
    act(() => editor.commands.setTextSelection({ from: 1, to: 8 }));
    expect(
      screen.getByRole('toolbar', { name: 'Text Formatting' })
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(body.querySelector('strong')).toHaveTextContent('Opening');

    fireEvent.click(screen.getByRole('button', { name: 'Ask Jovie' }));
    expect(onAskJovie).toHaveBeenCalledWith({
      from: 1,
      to: 8,
      text: 'Opening',
    });
    fireEvent.blur(body);
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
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

  it('inserts a block from the slash menu with the keyboard', () => {
    render(
      <RichTextEditor
        content={{ type: 'doc', content: [] }}
        onChange={vi.fn()}
        ariaLabel='Document Body'
      />
    );

    const body = screen.getByRole('textbox', { name: 'Document Body' });
    const editor = focusEditor(body);
    act(() => editor.commands.insertContent('/'));
    expect(screen.getByRole('listbox', { name: 'Insert Block' })).toBeVisible();
    fireEvent.keyDown(body, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Heading 2' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.keyDown(body, { key: 'Enter' });

    expect(body.querySelector('h2')).toBeInTheDocument();
    expect(body).not.toHaveTextContent('/');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('dismisses the slash menu with Escape and leaves ordinary slashes alone', () => {
    render(
      <RichTextEditor
        content={{ type: 'doc', content: [] }}
        onChange={vi.fn()}
        ariaLabel='Document Body'
      />
    );

    const body = screen.getByRole('textbox', { name: 'Document Body' });
    const editor = focusEditor(body);
    act(() => editor.commands.insertContent('/'));
    fireEvent.keyDown(body, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(body).toHaveTextContent('/');
    act(() => editor.commands.insertContent('path/'));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(body).toHaveTextContent('/path/');
  });

  it('pastes Markdown blocks and marks into the shared rich-text document', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={{ type: 'doc', content: [] }}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );

    const body = screen.getByRole('textbox', { name: 'Document Body' });
    focusEditor(body);
    fireEvent.paste(body, {
      clipboardData: {
        getData: (type: string) =>
          type === 'text/plain'
            ? '# Launch\n\n**Announce**\n\n[] Follow up'
            : '',
      },
    });

    expect(body.querySelector('h1')).toHaveTextContent('Launch');
    expect(body.querySelector('strong')).toHaveTextContent('Announce');
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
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
  it('inserts the selected mention with arrow keys and Enter', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={{ type: 'doc' }}
        onChange={onChange}
        ariaLabel='Document content'
        mentions={{
          entities: [
            { kind: 'release', id: 'release-1', label: 'Night Drive' },
            { kind: 'dsp', id: 'apple_music', label: 'Apple Music' },
          ],
          onOpen: vi.fn(),
        }}
      />
    );
    const editor = await screen.findByLabelText('Document content');
    act(() => editor.focus());
    await user.paste('@');
    const picker = await screen.findByRole('listbox');
    expect(picker).toBeVisible();
    fireEvent.keyDown(editor, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Apple Music/ })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.keyDown(editor, { key: 'Enter' });
    expect(
      await screen.findByRole('button', { name: 'Apple Music' })
    ).toBeVisible();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        plainText: 'Apple Music ',
      })
    );
    await user.paste('@');
    expect(await screen.findByRole('listbox')).toBeVisible();
    fireEvent.keyDown(editor, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

function focusEditor(body: HTMLElement): Editor {
  fireEvent.focus(body);
  return (body as HTMLElement & { editor: Editor }).editor;
}
