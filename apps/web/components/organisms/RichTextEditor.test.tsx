import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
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
  it('does not report an edit on open or when toggling editability', () => {
    const onChange = vi.fn();
    const props = { content, onChange, ariaLabel: 'Document Body' };
    const view = render(<RichTextEditor {...props} />);
    const body = screen.getByRole('textbox', { name: 'Document Body' });
    expect(onChange).not.toHaveBeenCalled();

    view.rerender(<RichTextEditor {...props} readOnly />);
    expect(body).toHaveAttribute('contenteditable', 'false');
    view.rerender(<RichTextEditor {...props} />);
    expect(body).toHaveAttribute('contenteditable', 'true');
    expect(onChange).not.toHaveBeenCalled();

    const editor = focusEditor(body);
    act(() => editor.commands.insertContentAt(1, 'First edit. '));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ plainText: 'First edit. Opening beat' })
    );
  });

  it('reveals formatting for a selection and quotes the selected range to Jovie', async () => {
    const onAskJovie = vi.fn();
    const { container } = render(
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
    await expectNoA11yViolations(container);
  });

  it('does not report caret-only normalization after a final list as an edit', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={{
          type: 'doc',
          content: [
            {
              type: 'bulletList',
              content: [
                {
                  type: 'listItem',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'Final item' }],
                    },
                  ],
                },
              ],
            },
          ],
        }}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );
    const editor = focusEditor(
      screen.getByRole('textbox', { name: 'Document Body' })
    );
    act(() => editor.commands.setTextSelection({ from: 3, to: 6 }));
    expect(onChange).not.toHaveBeenCalled();
    act(() => editor.commands.insertContentAt(3, 'An edit. '));
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('publishes a real plugin edit appended to an unchanged root transaction', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={content}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );
    const editor = focusEditor(
      screen.getByRole('textbox', { name: 'Document Body' })
    );
    const plugin = new PluginKey('fixture-document-edit');
    editor.registerPlugin(
      new Plugin({
        key: plugin,
        appendTransaction(transactions, _previous, state) {
          if (!transactions.some(transaction => transaction.getMeta(plugin)))
            return;
          return state.tr.insertText('Plugin edit. ', 1);
        },
      })
    );
    const root = editor.state.tr.setMeta(plugin, true);
    expect(root.docChanged).toBe(false);
    act(() => editor.view.dispatch(root));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ plainText: 'Plugin edit. Opening beat' })
    );
  });

  it('publishes final-list edits, undo and redo without a caret-only update', () => {
    const onChange = vi.fn();
    render(
      <RichTextEditor
        content={{
          type: 'doc',
          content: [
            {
              type: 'bulletList',
              content: [
                {
                  type: 'listItem',
                  content: [
                    {
                      type: 'paragraph',
                      content: [{ type: 'text', text: 'Last beat' }],
                    },
                  ],
                },
              ],
            },
          ],
        }}
        onChange={onChange}
        ariaLabel='Document Body'
      />
    );
    const editor = focusEditor(
      screen.getByRole('textbox', { name: 'Document Body' })
    );
    act(() => editor.commands.setTextSelection(3));
    expect(onChange).not.toHaveBeenCalled();
    act(() => editor.commands.insertContent('New '));
    expect(onChange.mock.lastCall?.[0].plainText.trim()).toBe('New Last beat');
    act(() => editor.commands.undo());
    expect(onChange.mock.lastCall?.[0].plainText.trim()).toBe('Last beat');
    act(() => editor.commands.redo());
    expect(onChange.mock.lastCall?.[0].plainText.trim()).toBe('New Last beat');
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('offers compact selection commands without a persistent toolbar or focus trap', async () => {
    render(
      <RichTextEditor
        content={content}
        onChange={vi.fn()}
        ariaLabel='Document Body'
      />
    );
    const body = screen.getByRole('textbox', { name: 'Document Body' });
    const editor = focusEditor(body);
    const toolbar = () =>
      screen.queryByRole('toolbar', { name: 'Text Formatting' });
    expect(toolbar()).not.toBeInTheDocument();

    act(() => editor.commands.setTextSelection({ from: 1, to: 8 }));
    expect(toolbar()).toBeVisible();
    const style = screen.getByRole('button', { name: 'Text style' });
    const list = screen.getByRole('button', { name: 'List style' });
    style.focus();
    fireEvent.keyDown(style, { key: 'ArrowRight' });
    expect(list).toHaveFocus();
    fireEvent.click(list);
    expect(screen.getByRole('button', { name: 'Numbered List' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Inline code' }));
    expect(body.querySelector('code')).toHaveTextContent('Opening');
    fireEvent.click(screen.getByRole('button', { name: 'More formatting' }));
    expect(screen.getByRole('button', { name: 'Strikethrough' })).toBeVisible();

    fireEvent.keyDown(screen.getByRole('button', { name: 'More formatting' }), {
      key: 'Escape',
    });
    expect(toolbar()).not.toBeInTheDocument();
    await waitFor(() => expect(body).toHaveFocus());
    act(() => editor.commands.setTextSelection({ from: 1, to: 7 }));
    expect(toolbar()).toBeVisible();
  });

  it('preserves an in-progress link across a save-status rerender', async () => {
    const props = { content, onChange: vi.fn(), ariaLabel: 'Document Body' };
    const view = render(<RichTextEditor {...props} statusLabel='Saving' />);
    const body = screen.getByRole('textbox', { name: 'Document Body' });
    const editor = focusEditor(body);
    act(() => editor.commands.setTextSelection({ from: 1, to: 8 }));
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const link = screen.getByLabelText('Link URL');
    await userEvent.type(link, 'https://jov.ie/release');

    // jsdom has no layout for Floating UI to position the selection popup.
    view.rerender(<RichTextEditor {...props} statusLabel='Saved' />);
    expect(screen.getByLabelText('Link URL')).toHaveValue(
      'https://jov.ie/release'
    );
    expect(link).toHaveFocus();

    fireEvent.keyDown(link, { key: 'Escape' });
    expect(screen.queryByLabelText('Link URL')).toBeNull();
    await waitFor(() => expect(body).toHaveFocus());
  });

  it('shows no formatting toolbar for a selection in a read-only document', () => {
    render(
      <RichTextEditor
        content={content}
        onChange={vi.fn()}
        ariaLabel='Document Body'
        readOnly
      />
    );
    const editor = focusEditor(
      screen.getByRole('textbox', { name: 'Document Body' })
    );
    act(() => editor.commands.setTextSelection({ from: 1, to: 8 }));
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
            ? '# Launch\n\n**Announce**\n\n````text\n[] literal\n```\n- [] also literal\n````\n\n[] Follow up'
            : '',
      },
    });

    expect(body.querySelector('h1')).toHaveTextContent('Launch');
    expect(body.querySelector('strong')).toHaveTextContent('Announce');
    expect(body.querySelector('pre code')?.textContent).toBe(
      '[] literal\n```\n- [] also literal'
    );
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

  it('drops the card chrome on a page surface', () => {
    const props = { content, onChange: vi.fn(), ariaLabel: 'Document Body' };
    const { container, unmount } = render(<RichTextEditor {...props} />);
    expect(container.firstChild).toHaveClass('border', 'bg-surface-1');
    unmount();

    const page = render(<RichTextEditor {...props} surface='page' />);
    expect(page.container.firstChild).not.toHaveClass('border');
    expect(page.container.firstChild).not.toHaveClass('bg-surface-1');
    const field = screen.getByRole('textbox', { name: 'Document Body' });
    expect(field).toHaveAttribute('contenteditable', 'true');
    expect(field.style.boxShadow).toBe('');
    expect(field.closest('.border')).toBeNull();
    expect(
      screen.getByRole('textbox', { name: 'Document Body' }).className
    ).not.toContain('focus-visible:bg-');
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

function focusEditor(body: HTMLElement): Editor {
  fireEvent.focus(body);
  return (body as HTMLElement & { editor: Editor }).editor;
}
