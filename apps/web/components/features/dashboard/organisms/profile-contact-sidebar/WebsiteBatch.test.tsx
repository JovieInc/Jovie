import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FetchError } from '@/lib/queries/fetch';
import {
  detectLinkForReview,
  detectPlatform,
} from '@/lib/utils/platform-detection';
import { WebsiteBatch } from './WebsiteBatch';

afterEach(cleanup);
describe('website review', () => {
  it('does not mark a refused website as added or swallow the next line', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(
        new FetchError('Blocked', 422, undefined, {
          error: 'This address looks like another site.',
        })
      )
      .mockResolvedValue(undefined);
    render(
      <WebsiteBatch
        text={'https://sp0tify.example\nhttps://tickets.example'}
        onSave={save}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
    expect(
      await screen.findByText('This address looks like another site.')
    ).toBeVisible();
    expect(screen.getAllByText('Added')).toHaveLength(1);
  });

  it('never turns a website path or suffix into a known platform', () => {
    expect(detectPlatform('https://artist.me/').isValid).toBe(false);
    expect(detectLinkForReview('https://artist.me/').isValid).toBe(true);
    for (const input of [
      'https://shop.example/spotify.com',
      'https://spotify.com.example',
      'https://shop.example@other.example',
      'http://shop.example',
    ]) {
      expect(detectLinkForReview(input).isValid).toBe(false);
    }
    expect(
      detectLinkForReview('https://tickets.example/Pass?key=A')
    ).toMatchObject({
      isValid: true,
      platform: { id: 'website' },
      normalizedUrl: 'https://tickets.example/Pass?key=A',
    });
  });

  it('stops the rest of a batch if a manager switches between two artists with the same name', async () => {
    const first = Promise.withResolvers<void>();
    const save = vi.fn().mockReturnValue(first.promise);
    const { unmount } = render(
      <WebsiteBatch
        text={'https://shop.example\nhttps://tickets.example'}
        onSave={save}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
    unmount();
    first.resolve();
    await first.promise;
    expect(save).toHaveBeenCalledOnce();
  });
});
