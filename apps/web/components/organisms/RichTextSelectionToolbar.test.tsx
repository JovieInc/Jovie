import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Editor } from '@tiptap/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRichTextExtensions } from '@/lib/rich-text/extensions';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { SelectionToolbar } from './RichTextSelectionToolbar';

Object.defineProperty(Range.prototype, 'getClientRects', {
  value: () => [],
});
Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
  value: () => new DOMRect(0, 0, 0, 0),
});

let editor: Editor;

function openToolbar(onAskJovie?: () => void) {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: createRichTextExtensions(),
    content: '<p>Opening beat</p>',
  });
  editor.commands.setTextSelection({ from: 1, to: 8 });
  return render(<SelectionToolbar editor={editor} onAskJovie={onAskJovie} />);
}

function applyLink(href: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Link' }));
  fireEvent.change(screen.getByLabelText('Link URL'), {
    target: { value: href },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
}

describe('SelectionToolbar', () => {
  afterEach(() => editor.destroy());

  it('links the selection and closes the link panel', () => {
    openToolbar();
    applyLink('https://jov.ie/release');
    expect(editor.getAttributes('link').href).toBe('https://jov.ie/release');
    expect(screen.queryByLabelText('Link URL')).toBeNull();
  });

  it.each(['ftp://jov.ie', 'not a link'])(
    'rejects %s and leaves the selection unlinked',
    href => {
      openToolbar();
      applyLink(href);
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Enter an HTTP, HTTPS, or email link.'
      );
      expect(editor.isActive('link')).toBe(false);
    }
  );

  it('keeps a typed link and its focus across a rerender, then closes on Escape', async () => {
    const view = openToolbar();
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const link = screen.getByLabelText('Link URL');
    await userEvent.type(link, 'https://jov.ie/draft');

    view.rerender(<SelectionToolbar editor={editor} onAskJovie={vi.fn()} />);
    expect(screen.getByLabelText('Link URL')).toHaveValue(
      'https://jov.ie/draft'
    );
    expect(link).toHaveFocus();
    await expectNoA11yViolations(view.container);

    fireEvent.keyDown(link, { key: 'Escape' });
    expect(screen.queryByLabelText('Link URL')).toBeNull();
    expect(editor.isActive('link')).toBe(false);
  });

  it.each([
    ['Text style', 'Heading 2', 'heading'],
    ['List style', 'Task List', 'taskList'],
    ['More formatting', 'Block Quote', 'blockquote'],
  ])('applies %s > %s and closes the panel', (panel, action, node) => {
    openToolbar();
    const trigger = screen.getByRole('button', { name: panel });
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: action }));
    expect(editor.isActive(node)).toBe(true);
    expect(screen.queryByRole('button', { name: action })).toBeNull();
  });

  it('moves focus along the toolbar with the arrow, Home and End keys', () => {
    openToolbar(vi.fn());
    const first = screen.getByRole('button', { name: 'Text style' });
    const last = screen.getByRole('button', { name: 'Ask Jovie' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByRole('button', { name: 'List style' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'ArrowRight' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'ArrowLeft' });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: 'Home' });
    expect(first).toHaveFocus();
  });

  it('offers Ask Jovie only when a handler is given', () => {
    const onAskJovie = vi.fn();
    const view = openToolbar();
    expect(screen.queryByRole('button', { name: 'Ask Jovie' })).toBeNull();
    view.rerender(<SelectionToolbar editor={editor} onAskJovie={onAskJovie} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ask Jovie' }));
    expect(onAskJovie).toHaveBeenCalledWith({
      from: 1,
      to: 8,
      text: 'Opening',
    });
  });
});
