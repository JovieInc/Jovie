import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibrarySharePassphraseGate } from './LibrarySharePassphraseGate';

function renderGate(onUnlock = vi.fn(async () => true)) {
  return {
    onUnlock,
    ...render(
      <LibrarySharePassphraseGate
        title='Private drop'
        artistName='Avery Stone'
        onUnlock={onUnlock}
      />
    ),
  };
}

describe('LibrarySharePassphraseGate certificate', () => {
  it('keeps the unlock action live on an empty field and asks for it on submit', async () => {
    const user = userEvent.setup();
    const { container, onUnlock } = renderGate();

    const unlock = screen.getByRole('button', { name: 'Unlock drop' });
    expect(unlock).toBeEnabled();
    await user.click(unlock);

    expect(onUnlock).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Enter the passphrase to unlock this share.'
    );
    await expectNoA11yViolations(container);
  });

  it('reports a wrong passphrase and keeps the field editable', async () => {
    const user = userEvent.setup();
    const onUnlock = vi.fn(async () => false);
    const { container } = renderGate(onUnlock);

    const field = screen.getByLabelText('Passphrase');
    await user.type(field, 'summer');
    await user.click(screen.getByRole('button', { name: 'Unlock drop' }));

    expect(onUnlock).toHaveBeenCalledWith('summer');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Incorrect passphrase. Try again.'
    );
    expect(field).toHaveValue('summer');
    expect(field).toBeEnabled();
    await expectNoA11yViolations(container);
  });

  it('surfaces a rejected unlock instead of leaving the gate spinning', async () => {
    const user = userEvent.setup();
    const onUnlock = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const { container } = renderGate(onUnlock);

    const field = screen.getByLabelText('Passphrase');
    await user.type(field, 'summer');
    await user.click(screen.getByRole('button', { name: 'Unlock drop' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not unlock this.'
    );
    expect(screen.getByRole('button', { name: 'Unlock drop' })).toBeEnabled();
    await expectNoA11yViolations(container);
  });

  it('keeps the typed passphrase and focus across a parent re-render and Escape', async () => {
    const user = userEvent.setup();
    const onUnlock = vi.fn(async () => true);
    const { rerender } = renderGate(onUnlock);
    const field = screen.getByLabelText('Passphrase');

    await user.type(field, 'summer-lights');
    expect(field).toHaveValue('summer-lights');
    expect(field).toHaveFocus();

    rerender(
      <LibrarySharePassphraseGate
        title='Private drop'
        artistName='Avery Stone'
        onUnlock={onUnlock}
      />
    );
    expect(field).toHaveValue('summer-lights');
    expect(field).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(field).toHaveValue('summer-lights');
  });

  it('unlocks with the correct passphrase', async () => {
    const user = userEvent.setup();
    const onUnlock = vi.fn(async () => true);
    renderGate(onUnlock);

    await user.type(screen.getByLabelText('Passphrase'), 'summer');
    await user.click(screen.getByRole('button', { name: 'Unlock drop' }));

    expect(onUnlock).toHaveBeenCalledWith('summer');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
