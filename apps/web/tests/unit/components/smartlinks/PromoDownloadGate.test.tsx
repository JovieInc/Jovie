import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PromoDownloadGate } from '@/app/[username]/[slug]/download/PromoDownloadGate';

function renderGate() {
  return render(
    <PromoDownloadGate
      releaseId='release'
      creatorProfileId='artist'
      files={[
        {
          id: 'file',
          title: 'Promo track',
          fileName: 'promo.mp3',
          fileMimeType: 'audio/mpeg',
          fileSizeBytes: null,
        },
      ]}
    />
  );
}

function submitEmail() {
  const input = screen.getByRole('textbox', { name: 'Email address' });
  fireEvent.change(input, { target: { value: 'artist@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Get Download' }));
  return input;
}

describe('promo download field errors', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('links the invalid email error and returns focus to the email field', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: 'Invalid email address' }, { status: 400 })
        )
    );
    renderGate();
    const input = submitEmail();
    const error = await screen.findByRole('alert');
    expect(input).toHaveAttribute('name', 'email');
    expect(input).toHaveAttribute('spellcheck', 'false');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', error.id);
    await waitFor(() => expect(input).toHaveFocus());

    fireEvent.change(input, { target: { value: 'fixed@example.com' } });
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('returns focus to the first visible digit for a rejected code', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({}))
        .mockResolvedValueOnce(
          Response.json({ error: 'Invalid verification code' }, { status: 400 })
        )
    );
    renderGate();
    submitEmail();
    const digit = await screen.findByRole('textbox', { name: 'Digit 1 of 6' });
    fireEvent.paste(digit, { clipboardData: { getData: () => '123456' } });

    const error = await screen.findByRole('alert');
    expect(digit).toHaveAttribute('aria-invalid', 'true');
    expect(digit).toHaveAttribute('aria-describedby', error.id);
    await waitFor(() => expect(digit).toHaveFocus());
  });

  it('announces general failures without marking the email incorrect', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: 'Try again later' }, { status: 429 })
        )
    );
    renderGate();
    const input = submitEmail();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Try again later'
    );
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });
});
