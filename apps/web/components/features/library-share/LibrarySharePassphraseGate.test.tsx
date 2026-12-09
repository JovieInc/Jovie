import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { LibrarySharePassphraseGate } from './LibrarySharePassphraseGate';

it('prompts for a launch passphrase and allows retry after rejection', async () => {
  const user = userEvent.setup();
  const onUnlock = vi.fn().mockResolvedValue(false);
  render(
    <LibrarySharePassphraseGate
      title='Midnight Drive press kit'
      artistName='Tim White'
      onUnlock={onUnlock}
    />
  );

  expect(
    screen.getByText(/enter the passphrase to view this launch/i)
  ).toBeVisible();
  const submit = screen.getByRole('button', { name: 'Unlock launch' });
  expect(submit).toBeDisabled();

  await user.type(screen.getByLabelText('Passphrase'), 'wrong');
  await user.click(submit);

  expect(onUnlock).toHaveBeenCalledWith('wrong');
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Incorrect passphrase. Try again.'
  );
  expect(submit).toBeEnabled();
});
