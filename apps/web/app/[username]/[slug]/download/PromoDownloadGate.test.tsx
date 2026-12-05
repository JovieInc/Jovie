import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
});
