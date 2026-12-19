import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LibrarySharePassphraseGate } from './LibrarySharePassphraseGate';

describe('LibrarySharePassphraseGate', () => {
  it('asks for a passphrase to view the pack without drop slang', async () => {
    const onUnlock = vi.fn().mockResolvedValue(true);
    render(
      <LibrarySharePassphraseGate
        title='Label Review Pack'
        artistName='Tim White'
        onUnlock={onUnlock}
      />
    );

    expect(
      screen.getByText(
        'Shared by Tim White. Enter the passphrase to view this pack.'
      )
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\bview this drop\b/i);

    fireEvent.change(screen.getByLabelText('Passphrase'), {
      target: { value: 'secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock pack' }));

    await waitFor(() => {
      expect(onUnlock).toHaveBeenCalledWith('secret');
    });
  });
});
