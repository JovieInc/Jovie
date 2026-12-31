import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PreviewPanelData } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  buildProfileDetailRows,
  buildProfileLinkRows,
  ProfileRailDetails,
} from './ProfileRailDetails';

const base: PreviewPanelData = {
  username: 'alex',
  displayName: 'Alex Rivera',
  avatarUrl: null,
  bio: null,
  genres: null,
  location: null,
  hometown: null,
  activeSinceYear: null,
  links: [],
  profilePath: '/alex',
  dspConnections: {
    spotify: { connected: false, artistName: null },
    appleMusic: { connected: false, artistName: null },
  },
};

const link = (id: string, platform: string, url: string, isVisible = true) => ({
  id,
  title: platform,
  url,
  platform,
  isVisible,
});

it('shows artist handles and leaves service routes as hosts', () => {
  const rows = buildProfileLinkRows([
    link('a', 'soundcloud', 'https://soundcloud.com/lumen-finch'),
    link('b', 'venmo', 'https://venmo.com/u/LumenFinch?ref=share'),
    link('c', 'venmo', 'https://venmo.com/@LumenMusic'),
    link('d', 'soundcloud', 'https://soundcloud.com/discover'),
    link('e', 'venmo', 'https://venmo.com/pay'),
  ]);
  expect(rows.map(row => row.value)).toEqual([
    '@lumen-finch',
    '@LumenFinch',
    '@LumenMusic',
    'soundcloud.com',
    'venmo.com',
  ]);
});

describe('buildProfileDetailRows', () => {
  it('leaves out every fact the profile does not have', () => {
    expect(buildProfileDetailRows(base)).toEqual([]);
    expect(
      buildProfileDetailRows({ ...base, location: '  ', genres: [' '] })
    ).toEqual([]);
  });

  it('orders facts, then connected stores, falling back to Connected', () => {
    const rows = buildProfileDetailRows({
      ...base,
      location: 'Los Angeles, CA',
      activeSinceYear: 2019,
      dspConnections: {
        spotify: { connected: true, artistName: null },
        appleMusic: { connected: true, artistName: 'Alex R' },
      },
    });
    expect(rows.map(row => [row.label, row.value])).toEqual([
      ['Location', 'Los Angeles, CA'],
      ['Active Since', '2019'],
      ['Spotify', 'Connected'],
      ['Apple Music', 'Alex R'],
    ]);
  });
});

describe('buildProfileLinkRows', () => {
  it('keeps visible links, dedupes them, and values each by handle or host', () => {
    const rows = buildProfileLinkRows([
      link('a', 'instagram', 'https://instagram.com/alexrivera'),
      link('b', 'instagram', 'https://instagram.com/alexrivera'),
      link('c', 'website', 'https://www.alexrivera.com/tour'),
      link('d', 'tiktok', 'https://tiktok.com/@hidden', false),
    ]);
    expect(rows.map(row => row.value)).toEqual([
      '@alexrivera',
      'alexrivera.com',
    ]);
  });
});

describe('ProfileRailDetails', () => {
  it('uses canonical platform casing while preserving handles and hosts', () => {
    const cases = [
      ['youtube', 'https://youtube.com/@AlexRivera', 'YouTube', '@AlexRivera'],
      ['soundcloud', 'https://soundcloud.com', 'SoundCloud', 'soundcloud.com'],
      ['venmo', 'https://venmo.com', 'Venmo', 'venmo.com'],
      ['website', 'https://alexrivera.com', 'Website', 'alexrivera.com'],
      [
        'instagram',
        'https://instagram.com/AlexRivera',
        'Instagram',
        '@AlexRivera',
      ],
      ['tiktok', 'https://tiktok.com/@AlexRivera', 'TikTok', '@AlexRivera'],
    ];
    render(
      <ProfileRailDetails
        previewData={{
          ...base,
          links: cases.map(([id, url]) => link(id, id, url)),
        }}
      />
    );

    const section = within(screen.getByTestId('profile-rail-links'));
    for (const [, , label, value] of cases) {
      expect(
        section.getByText(label).closest('[data-property-row]')
      ).toHaveTextContent(value);
    }
  });

  it('renders nothing for a new profile, so the rail ends cleanly', () => {
    const { container } = render(<ProfileRailDetails previewData={base} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders details and links as aligned property rows', async () => {
    const { container } = render(
      <ProfileRailDetails
        previewData={{
          ...base,
          hometown: 'New Brunswick, NJ',
          genres: ['House', 'Techno'],
          links: [link('a', 'instagram', 'https://instagram.com/alexrivera')],
        }}
      />
    );
    const details = screen.getByTestId('profile-rail-details');
    expect(
      within(details).getByText('Hometown').closest('[data-property-row]')
    ).toHaveTextContent('New Brunswick, NJ');
    expect(
      within(details).getByText('Genres').closest('[data-property-row]')
    ).toHaveTextContent('House, Techno');
    const links = screen.getByTestId('profile-rail-links');
    expect(links).toHaveTextContent('Instagram');
    expect(links).toHaveTextContent('@alexrivera');
    await expectNoA11yViolations(container);
  });

  it('caps the link preview and points the rest to Profile', () => {
    const links = Array.from({ length: 8 }, (_, index) =>
      link(`l${index}`, 'website', `https://site-${index}.example.com`)
    );
    render(<ProfileRailDetails previewData={{ ...base, links }} />);
    const section = screen.getByTestId('profile-rail-links');
    expect(section.querySelectorAll('[data-property-row]')).toHaveLength(6);
    expect(section).toHaveTextContent('2 more in Profile');
  });
});
