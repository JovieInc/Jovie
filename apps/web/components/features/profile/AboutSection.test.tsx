import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PublicContact } from '@/types/contacts';
import type { PressPhoto } from '@/types/press-photos';
import { AboutSection } from './AboutSection';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

const bookingContact: PublicContact = {
  id: 'contact-1',
  role: 'bookings',
  roleLabel: 'Booking',
  territorySummary: 'Worldwide',
  territoryCount: 1,
  channels: [{ type: 'email', encoded: 'bW9va0BleGFtcGxlLmNvbQ==' }],
};

describe('AboutSection', () => {
  it('renders booking/contact entries and keeps credits out of About (JOV-14241)', () => {
    render(
      <AboutSection
        artist={PROFILE_STORY_ARTIST}
        creditSegments={[
          {
            type: 'text',
            text: "Tim White's credited collaborators include ",
          },
          {
            type: 'artist',
            text: 'Guest Vocalist',
            href: '/guestvocalist',
          },
          { type: 'text', text: ' on "' },
          {
            type: 'release',
            text: 'Neon Circuit',
            href: '/timwhite/neon-circuit',
          },
          { type: 'text', text: '".' },
        ]}
        contacts={[bookingContact]}
      />
    );

    expect(screen.queryByTestId('profile-about-credits')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Guest Vocalist' })).toBeNull();

    const contacts = screen.getByTestId('profile-about-contacts');
    expect(contacts).toBeVisible();
    expect(screen.getByRole('link', { name: /Booking/ })).toHaveAttribute(
      'href',
      '/timwhite?mode=contact'
    );
  });

  it('omits contact blocks on sparse profiles', () => {
    render(<AboutSection artist={PROFILE_STORY_ARTIST} contacts={[]} />);

    expect(screen.queryByTestId('profile-about-credits')).toBeNull();
    expect(screen.queryByTestId('profile-about-contacts')).toBeNull();
  });

  it('renders one row per contact role', () => {
    render(
      <AboutSection
        artist={PROFILE_STORY_ARTIST}
        creditSegments={[{ type: 'text', text: 'Credits.' }]}
        contacts={[
          { ...bookingContact, id: 'brand-1', roleLabel: 'Brand partnerships' },
          {
            ...bookingContact,
            id: 'brand-2',
            roleLabel: 'Brand partnerships',
            companyLabel: 'Maverick',
          },
        ]}
      />
    );

    expect(
      screen.getAllByRole('link', { name: /Brand partnerships/ })
    ).toHaveLength(1);
    expect(screen.getByText('Maverick')).toBeVisible();
    expect(screen.queryByTestId('profile-about-credits')).toBeNull();
  });

  it('skips contacts with no reachable channel', () => {
    render(
      <AboutSection
        artist={PROFILE_STORY_ARTIST}
        contacts={[{ ...bookingContact, channels: [] }]}
      />
    );

    expect(screen.queryByTestId('profile-about-contacts')).toBeNull();
  });
});

describe('AboutSection text contrast contract (JOV-8873)', () => {
  it('raises muted copy to on-media/50 (white/50)', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const webRoot = process.cwd().endsWith('/apps/web')
      ? process.cwd()
      : resolve(process.cwd(), 'apps/web');
    const source = readFileSync(
      resolve(webRoot, 'components/features/profile/AboutSection.tsx'),
      'utf8'
    );
    expect(source).toContain('text-sm font-book text-on-media/50');
    expect(source).not.toContain('text-on-media/40');
    expect(source).not.toContain('text-white/40');
  });

  it('does not render Selected Credits in About (credits live in the release menu)', () => {
    render(
      <AboutSection
        artist={PROFILE_STORY_ARTIST}
        creditSegments={[{ type: 'text', text: 'Credits.' }]}
      />
    );
    expect(screen.queryByText('Selected Credits')).toBeNull();
    expect(screen.queryByTestId('profile-about-credits')).toBeNull();
  });

  it('uses tabular-nums for Active since and progressively discloses long press-photo grids', () => {
    const photos: PressPhoto[] = Array.from({ length: 8 }, (_, idx) => ({
      id: `photo-${idx + 1}`,
      blobUrl: `https://example.com/photo-${idx + 1}.avif`,
      smallUrl: `https://example.com/photo-${idx + 1}-s.avif`,
      mediumUrl: `https://example.com/photo-${idx + 1}-m.avif`,
      originalFilename: `press-${idx + 1}.avif`,
      sortOrder: idx,
    })) as unknown as PressPhoto[];

    render(
      <AboutSection
        artist={{ ...PROFILE_STORY_ARTIST, active_since_year: 2019 }}
        pressPhotos={photos}
        allowPhotoDownloads
      />
    );

    expect(screen.getByText('Active since 2019')).toHaveClass('tabular-nums');
    expect(
      screen.getAllByRole('button', { name: /^Download press-/ })
    ).toHaveLength(6);

    fireEvent.click(screen.getByRole('button', { name: 'Show all 8 photos' }));
    expect(
      screen.getAllByRole('button', { name: /^Download press-/ })
    ).toHaveLength(8);
  });

  it('marks the press-photo download button aria-busy while a download is in flight', async () => {
    const deferred: { resolve?: (value: Response) => void } = {};
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>(resolve => {
          deferred.resolve = resolve;
        })
    );
    const photo = {
      id: 'photo-busy',
      blobUrl: 'https://example.com/busy.avif',
      smallUrl: 'https://example.com/busy-s.avif',
      mediumUrl: 'https://example.com/busy-m.avif',
      originalFilename: 'busy.avif',
      sortOrder: 0,
    } as unknown as PressPhoto;

    render(
      <AboutSection
        artist={PROFILE_STORY_ARTIST}
        pressPhotos={[photo]}
        allowPhotoDownloads
      />
    );

    const button = screen.getByRole('button', { name: 'Download busy.avif' });
    fireEvent.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAccessibleName('Downloading busy.avif');

    deferred.resolve?.({
      ok: true,
      blob: async () => new Blob(['img']),
    } as unknown as Response);
    fetchSpy.mockRestore();
  });
});
