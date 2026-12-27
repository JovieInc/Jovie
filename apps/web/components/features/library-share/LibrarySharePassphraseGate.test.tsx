import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  LibrarySharePassphraseGate,
  type LibraryShareUnlockResult,
} from './LibrarySharePassphraseGate';

function renderGate(
  onUnlock: (passphrase: string) => Promise<LibraryShareUnlockResult>
) {
  return render(
    <LibrarySharePassphraseGate
      title='Label Review Pack'
      artistName='Tim White'
      onUnlock={onUnlock}
    />
  );
}

describe('LibrarySharePassphraseGate', () => {
  it('asks for the passphrase to view the files and stays axe-clean', async () => {
    const { container } = renderGate(vi.fn());

    expect(
      screen.getByText(
        'Shared by Tim White. Enter the passphrase to view these files.'
      )
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Unlock files' })).toBeDisabled();
    await expectNoA11yViolations(container);
  });

  it('submits the typed passphrase and reports a wrong one', async () => {
    const user = userEvent.setup();
    const onUnlock = vi.fn().mockResolvedValue('incorrect');
    renderGate(onUnlock);

    await user.type(screen.getByLabelText('Passphrase'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Unlock files' }));

    expect(onUnlock).toHaveBeenCalledWith('wrong');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Incorrect passphrase. Try again.'
    );
  });
});
