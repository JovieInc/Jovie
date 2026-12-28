import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  checkGuestPage,
  customerFailure,
} from '../../golden-path-walk/first-customer.mjs';

describe('signed-out artist page', () => {
  function guest(status, width = 300, shown = 'Test Artist', music = true) {
    const image = {
      decode: vi.fn(),
      currentSrc: 'photo.jpg',
      naturalWidth: width,
      naturalHeight: 300,
    };
    const photo = { waitFor: vi.fn(), evaluate: fn => fn(image) };
    const name = { waitFor: vi.fn(), innerText: async () => shown };
    const page = {
      goto: vi.fn(async () => ({ status: () => status })),
      url: () => 'https://jov.ie/test-artist',
      getByTestId: vi.fn(() => ({ filter: () => ({ first: () => name }) })),
      locator: vi.fn(selector => ({
        first: () =>
          music || !selector.includes('profile-home-rail')
            ? photo
            : { waitFor: vi.fn().mockRejectedValue(new Error('Timeout')) },
      })),
    };
    return { page, image };
  }
  it('requires a decoded photo and the selected artist name in the guest browser', async () => {
    const { page, image } = guest(200);
    const snap = vi.fn();
    await checkGuestPage(page, snap, 'test-artist', 'Test Artist', true);
    expect(page.getByTestId).toHaveBeenCalledWith('profile-header');
    expect(image.decode).toHaveBeenCalledTimes(2);
    expect(snap).toHaveBeenCalledWith('profile live', {}, page);
  });
  it('asks again when the waking page cancels a decode, but not for a broken photo', async () => {
    const cancelled = new Error('The source image cannot be decoded.');
    const { page, image } = guest(200);
    image.decode.mockRejectedValueOnce(cancelled);
    const snap = vi.fn();
    await checkGuestPage(page, snap, 'test-artist', 'Test Artist', true);
    expect(image.decode).toHaveBeenCalledTimes(3);
    expect(snap).toHaveBeenCalledOnce();

    const broken = guest(200);
    broken.image.decode.mockRejectedValue(cancelled);
    const error = await checkGuestPage(
      broken.page,
      vi.fn(),
      'test-artist',
      'Test Artist',
      true
    ).catch(e => e);
    expect(error).toBe(cancelled);
    expect(broken.image.decode).toHaveBeenCalledTimes(3);
    expect(customerFailure(error)).toMatchObject({
      stage: 'public page photo',
      kind: 'picture did not load',
    });
  });
  it('looks for the ids both page layouts render, with the photo outside the name', () => {
    const read = file =>
      readFileSync(
        new URL(
          `../../../apps/web/components/features/profile/${file}`,
          import.meta.url
        ),
        'utf8'
      );
    const phone = read('ProfileIdentityHeader.tsx');
    expect(phone).toMatch(
      /<EntityHeaderThumbnail.*?data-testid='profile-identity-portrait'/su
    );
    expect(phone).toMatch(/<Heading[^>]*data-testid=\{headingTestId\}/su);
    expect(read('templates/ProfileCompactSurface.tsx')).toMatch(
      /headingTestId=\{\s*renderMode === 'preview' \? undefined : 'profile-header'/u
    );
    const desktop = read('templates/ProfileDesktopHero.tsx');
    expect(desktop).toMatch(
      /data-testid='profile-desktop-cover'[^<]*<DesktopSurfaceImage/su
    );
    expect(desktop).toMatch(/<Link[^>]*data-testid='profile-header'/su);
    // Releases: the phone's home rail and the computer's lead release.
    expect(read('ProfileHomeRail.tsx')).toMatch(
      /data-testid='profile-home-rail'.*?<ProfileFeaturedShelf/su
    );
    expect(read('templates/ProfileDesktopSurface.tsx')).toMatch(
      /data-testid='profile-desktop-lead-release'\s*>\s*<ReleaseArtworkThumb/su
    );
  });
  it('reports only a genuinely private 404 as page still private', async () => {
    const { page } = guest(404);
    const snap = vi.fn();
    await checkGuestPage(page, snap, 'test-artist', 'Test Artist', false);
    expect(snap).toHaveBeenCalledWith('page still private', {}, page);
  });
  it.each([
    [404, true, 300],
    [500, false, 300],
    [200, false, 300],
    [200, true, 0],
    [200, true, 300, 'Another Artist'],
    [200, true, 300, 'Test Artist', false],
  ])(
    'rejects HTTP %i with unexpected visibility, a missing photo, another name or no music',
    async (status, visible, width, shown, music) => {
      const { page } = guest(status, width, shown, music);
      await expect(
        checkGuestPage(page, vi.fn(), 'test-artist', 'Test Artist', visible)
      ).rejects.toThrow();
    }
  );
});
