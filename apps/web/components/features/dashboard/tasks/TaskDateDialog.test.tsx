import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TaskDateDialog } from './TaskDateDialog';

it('applies a local date only after saving', async () => {
  const user = userEvent.setup(),
    onSave = vi.fn();
  render(<TaskDateDialog dueAt={null} onSave={onSave} onClose={vi.fn()} />);
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Due Date'), {
    target: { value: '2030-05-04' },
  });
  expect(onSave).not.toHaveBeenCalled();
  await user.click(save);
  expect(onSave).toHaveBeenCalledWith(new Date(2030, 4, 4));
});

it('keeps the draft and focus through a parent update and cancels on Escape', async () => {
  const user = userEvent.setup();
  const onSave = vi.fn(),
    onClose = vi.fn();
  const { rerender } = render(
    <TaskDateDialog dueAt={null} onSave={onSave} onClose={onClose} />
  );
  const input = screen.getByLabelText('Due Date');
  await user.type(input, '2031-11-23');
  rerender(
    <TaskDateDialog
      dueAt={new Date(2030, 1, 1)}
      onSave={onSave}
      onClose={onClose}
    />
  );
  expect(input).toHaveValue('2031-11-23');
  expect(input).toHaveFocus();
  await expectNoA11yViolations(screen.getByRole('alertdialog'));
  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalled();
  expect(onSave).not.toHaveBeenCalled();
});
