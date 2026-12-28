import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PromoDownloadGate } from './PromoDownloadGate';

describe('PromoDownloadGate', () => {
  it('draws the email field focus ring on the whole composite field', () => {
    render(
      <PromoDownloadGate
        releaseId='release-1'
        creatorProfileId='creator-1'
        files={[
          {
            id: 'file-1',
            title: 'Club Mix',
            fileName: 'club-mix.mp3',
            fileMimeType: 'audio/mpeg',
            fileSizeBytes: 4 * 1024 * 1024,
          },
        ]}
      />
    );

    expect(
      screen
        .getByLabelText('Email address')
        .closest("[data-component='composite-field']")
    ).toHaveAttribute('data-surface', 'field');
  });

  afterEach(() => vi.unstubAllGlobals());

  it('comes back to the code after a reload, and the address can be changed (JOV-18361)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: true }))
    );
    const gate = (
      <PromoDownloadGate
        releaseId='release-1'
        creatorProfileId='creator-1'
        files={[
          {
            id: 'file-1',
            title: 'Club Mix',
            fileName: 'club-mix.mp3',
            fileMimeType: 'audio/mpeg',
            fileSizeBytes: 4 * 1024 * 1024,
          },
        ]}
      />
    );
    render(gate);
    const email = screen.getByLabelText('Email address');
    fireEvent.change(email, { target: { value: 'nora@example.com' } });
    fireEvent.submit(email.closest('form') as HTMLFormElement);
    await screen.findByText(/nora@example\.com/);

    cleanup();
    render(gate);
    expect(await screen.findByText(/nora@example\.com/)).toBeVisible();
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /change it/i }));
    expect(screen.getByLabelText('Email address')).toHaveValue(
      'nora@example.com'
    );
  });
});
