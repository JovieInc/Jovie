import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PublicContact } from '@/types/contacts';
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
        genres={['Folk']}
        contacts={[bookingContact]}
      />
    );

    expect(screen.queryByTestId('profile-about-credits')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Guest Vocalist' })).toBeNull();

    expect(screen.getByText('Folk')).toHaveClass('profile-genre');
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

  describe('role facts (JOV-16631)', () => {
    const modelFacts = {
      roles: ['model'],
      unit: 'imperial' as const,
      facts: [
        { fieldKey: 'mother_agency', value: { text: 'Atelier Nord, Paris' } },
        { fieldKey: 'height', value: { mm: 1778 } },
        { fieldKey: 'divisions', value: { items: ['Fashion', 'Commercial'] } },
      ],
    };

    it('renders lead, details and a Book action into contact when contacts exist', () => {
      render(
        <AboutSection
          artist={PROFILE_STORY_ARTIST}
          contacts={[bookingContact]}
          aboutFacts={modelFacts}
        />
      );

      const lead = screen.getByTestId('profile-about-lead');
      expect(lead).toHaveTextContent('Where to book');
      expect(lead).toHaveTextContent('Atelier Nord, Paris');
      expect(screen.getByRole('link', { name: 'Book' })).toHaveAttribute(
        'href',
        '/timwhite?mode=contact'
      );
      const details = screen.getByTestId('profile-about-details');
      expect(details).toHaveTextContent(`Height5'10", 178 cm`);
      expect(details).toHaveTextContent('DivisionsFashion, Commercial');
      expect(screen.queryByText(/on request/i)).toBeNull();
      expect(screen.queryByRole('button', { name: /request/i })).toBeNull();
    });

    it('renders no Book action when the profile has no contact route', () => {
      render(
        <AboutSection
          artist={PROFILE_STORY_ARTIST}
          contacts={[]}
          aboutFacts={modelFacts}
        />
      );
      expect(screen.getByTestId('profile-about-lead')).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Book' })).toBeNull();
    });

    it('leaves out a block with no data, title included', () => {
      render(
        <AboutSection
          artist={PROFILE_STORY_ARTIST}
          aboutFacts={{
            ...modelFacts,
            facts: [{ fieldKey: 'height', value: { mm: 1778 } }],
          }}
        />
      );
      expect(screen.queryByTestId('profile-about-lead')).toBeNull();
      expect(screen.getByTestId('profile-about-details')).toBeVisible();
      expect(screen.queryByTestId('profile-about-role-contacts')).toBeNull();
    });

    it('renders no role blocks without public facts or a supported role', () => {
      const { rerender } = render(
        <AboutSection
          artist={PROFILE_STORY_ARTIST}
          aboutFacts={{ ...modelFacts, facts: [] }}
        />
      );
      expect(screen.queryByTestId('profile-about-lead')).toBeNull();
      expect(screen.queryByTestId('profile-about-details')).toBeNull();

      rerender(
        <AboutSection
          artist={PROFILE_STORY_ARTIST}
          aboutFacts={{ ...modelFacts, roles: ['artist'] }}
        />
      );
      expect(screen.queryByTestId('profile-about-lead')).toBeNull();
      expect(screen.queryByTestId('profile-about-details')).toBeNull();
    });

    it('shows role facts for a profile with no bio instead of the empty state', () => {
      render(
        <AboutSection
          artist={{
            ...PROFILE_STORY_ARTIST,
            tagline: '',
            location: null,
            hometown: null,
          }}
          aboutFacts={modelFacts}
        />
      );
      expect(screen.queryByText('No information available yet.')).toBeNull();
      expect(screen.getByTestId('profile-about-details')).toBeVisible();
    });
  });

  it('shows the sentence from the songs only while there is no bio', () => {
    const songBio = 'Tim White’s records include A and B.';
    const { rerender } = render(
      <AboutSection
        artist={{
          ...PROFILE_STORY_ARTIST,
          tagline: undefined,
          song_bio: songBio,
        }}
      />
    );
    expect(screen.getByText(songBio)).toBeVisible();
    rerender(
      <AboutSection
        artist={{
          ...PROFILE_STORY_ARTIST,
          tagline: 'My words.',
          song_bio: songBio,
        }}
      />
    );
    expect(screen.getByText('My words.')).toBeVisible();
    expect(screen.queryByText(songBio)).toBeNull();
  });
});
