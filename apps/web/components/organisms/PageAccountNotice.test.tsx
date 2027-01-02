import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PageAccountNotice } from './PageAccountNotice';

describe('PageAccountNotice', () => {
  it.each([
    { reason: 'account-changed', refused: true },
    { reason: 'artist-changed', refused: true, unsavedText: 'Unsaved words' },
    { reason: 'page-account-missing', refused: true },
  ] as const)('is accessible when it explains $reason', async change => {
    const { container } = render(<PageAccountNotice change={change} />);
    await expectNoA11yViolations(container);
  });

  it('copies the typed text, and says so when the browser blocks it', async () => {
    const writeText = vi
      .fn()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(
      <PageAccountNotice
        change={{
          reason: 'artist-changed',
          refused: true,
          unsavedText: 'Unsaved words',
        }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy Unsaved Text' }));
    fireEvent.click(
      await screen.findByRole('button', { name: "Couldn't Copy. Try Again" })
    );
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible();
    expect(writeText).toHaveBeenLastCalledWith('Unsaved words');
    vi.unstubAllGlobals();
  });
});
