import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DocumentTitle, documentFields } from './DocumentTitle';

it('tabs into the title and preserves the caret on a local echo', async () => {
  const user = userEvent.setup();
  const change = vi.fn();
  const heading = (value: string) => (
    <div {...documentFields}>
      <DocumentTitle
        label='Document Title'
        placeholder='Untitled'
        value={value}
        onChange={change}
      />
    </div>
  );
  const { rerender } = render(heading('North'));
  const title = screen.getByRole('textbox', { name: 'Document Title' });
  await user.tab();
  expect(title).toHaveFocus();
  expect(title).not.toHaveAttribute('data-pointer-edit');
  expect(fireEvent.keyDown(title, { key: 'Enter' })).toBe(false);
  fireEvent.input(title, { target: { textContent: 'North Window' } });
  expect(change).toHaveBeenCalledWith('North Window');
  const text = title.firstChild;
  rerender(heading('North Window'));
  expect(title.firstChild).toBe(text);
  fireEvent.pointerDown(title);
  expect(title).toHaveAttribute('data-pointer-edit');
  await user.tab();
  expect(title).not.toHaveAttribute('data-pointer-edit');
  rerender(heading('New title'));
  expect(title).toHaveTextContent('New title');
  fireEvent.input(title, { target: { textContent: 'Line one\nLine two' } });
  expect(change).toHaveBeenLastCalledWith('Line one Line two');
  expect(title).toHaveTextContent('Line one Line two');
});
