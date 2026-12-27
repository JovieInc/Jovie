import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { expect, it, vi } from 'vitest';
import { CatalogPicker } from './CatalogPicker';

it('opens a short radio list without search and restores focus on Escape', async () => {
  const user = userEvent.setup();
  const onValueChange = vi.fn();
  const triggerRef = createRef<HTMLButtonElement>();
  const props = {
    id: 'merch',
    triggerRef,
    label: 'Merch',
    value: '',
    placeholder: 'Choose merch',
    options: [{ value: 'cap', label: 'Tour cap' }],
    onValueChange,
  };
  const { rerender } = render(<CatalogPicker {...props} />);
  const trigger = screen.getByRole('button', { name: 'Merch' });
  expect(trigger).toHaveTextContent('Choose merch');
  expect(trigger).toHaveAttribute('id', 'merch');
  expect(triggerRef.current).toBe(trigger);
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(screen.queryByPlaceholderText('Search...')).toBeNull();
  await user.keyboard('{Escape}');
  expect(trigger).toHaveFocus();
  expect(onValueChange).not.toHaveBeenCalled();
  await user.click(trigger);
  await user.click(screen.getByRole('menuitemradio', { name: 'Tour cap' }));
  expect(onValueChange).toHaveBeenCalledWith('cap');
  rerender(<CatalogPicker {...props} value='cap' disabled />);
  expect(trigger).toHaveAccessibleName('Merch, Tour cap');
  expect(trigger).toBeDisabled();
});
