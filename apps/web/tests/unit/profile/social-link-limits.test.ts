import { describe, expect, it } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import {
  applyPublicProfileLinkCaps,
  capProfileLinkInputs,
  publicProfileLinks,
} from '@/lib/profile/social-link-limits';
import {
  getContextAwareLinks,
  getHeaderSocialLinks,
} from '@/lib/utils/context-aware-links';
import type { LegacySocialLink } from '@/types/db';

const createLink = (
  id: string,
  platform: string,
  url: string
): LegacySocialLink => ({
  id,
  artist_id: 'artist-1',
  platform,
  url,
  clicks: 0,
  created_at: '2026-12-15T00:00:00.000Z',
});

describe('social link limits', () => {
  it('publishes the saved website name and path without exposing unchecked rows', () => {
    const time = new Date('2026-12-15T00:00:00Z');
    const ticket = {
      id: 'first',
      creatorProfileId: 'artist-1',
      platform: 'Website',
      platformType: 'websites',
      displayText: 'Billets',
      url: `${BASE_URL}/out/w_qrstuvwxyz012345`,
      isActive: true,
      clicks: null,
      sortOrder: 1,
      createdAt: time,
      updatedAt: time,
    };
    const visible = publicProfileLinks('artist-1', [
      ticket,
      { ...ticket, id: 'second', url: 'https://unchecked.example' },
    ]);
    expect(visible).toEqual([
      {
        id: ticket.id,
        artist_id: 'artist-1',
        displayText: 'Billets',
        platform: 'website',
        url: ticket.url,
        clicks: 0,
        created_at: time.toISOString(),
      },
    ]);
  });

  it('keeps up to 4 mode links and trims social links to fit max total 6', () => {
    const links = [
      createLink('m1', 'spotify', 'https://open.spotify.com/artist/1'),
      createLink('m2', 'apple_music', 'https://music.apple.com/us/artist/1'),
      createLink('m3', 'soundcloud', 'https://soundcloud.com/artist-1'),
      createLink('m4', 'bandcamp', 'https://artist.bandcamp.com'),
      createLink('s1', 'instagram', 'https://instagram.com/artist'),
      createLink('s2', 'tiktok', 'https://tiktok.com/@artist'),
      createLink('s3', 'youtube', 'https://youtube.com/@artist'),
    ];

    const result = applyPublicProfileLinkCaps(links);

    expect(result.modeLinks).toHaveLength(4);
    expect(result.socialLinks).toHaveLength(2);
    expect(result.socialLinks.map(link => link.id)).toEqual(['s1', 's2']);
  });

  it('allows social links to scale up when mode links are fewer than four', () => {
    const links = [
      createLink('m1', 'spotify', 'https://open.spotify.com/artist/1'),
      createLink('s1', 'instagram', 'https://instagram.com/artist'),
      createLink('s2', 'tiktok', 'https://tiktok.com/@artist'),
      createLink('s3', 'youtube', 'https://youtube.com/@artist'),
      createLink('s4', 'facebook', 'https://facebook.com/artist'),
      createLink('s5', 'twitter', 'https://x.com/artist'),
    ];

    const result = applyPublicProfileLinkCaps(links);
    expect(result.modeLinks).toHaveLength(1);
    expect(result.socialLinks).toHaveLength(5);
  });

  it('caps API payloads with the same rules', () => {
    const payload = capProfileLinkInputs([
      { platform: 'spotify', url: 'https://open.spotify.com/artist/1' },
      { platform: 'apple_music', url: 'https://music.apple.com/us/artist/1' },
      { platform: 'instagram', url: 'https://instagram.com/artist' },
      { platform: 'tiktok', url: 'https://tiktok.com/@artist' },
      { platform: 'youtube', url: 'https://youtube.com/@artist' },
      { platform: 'twitter', url: 'https://x.com/artist' },
      { platform: 'facebook', url: 'https://facebook.com/artist' },
    ]);

    expect(payload).toHaveLength(6);
    expect(payload.map(link => link.platform)).toEqual([
      'spotify',
      'apple_music',
      'instagram',
      'tiktok',
      'youtube',
      'twitter',
    ]);
  });

  it('keeps the website and earnings links the profile editors offer', () => {
    // The production cert (JOV-14474) saves a website marker exactly like
    // this and reads it back; the cap used to drop these categories while
    // the save route still answered 200 (JOV-14551).
    const payload = capProfileLinkInputs([
      { platform: 'instagram', url: 'https://instagram.com/artist' },
      { platform: 'website', url: 'https://example.com/jovie-prodcert-check' },
      { platform: 'venmo', url: 'https://venmo.com/artist' },
    ]);

    expect(payload.map(link => link.platform)).toEqual([
      'instagram',
      'website',
      'venmo',
    ]);
  });

  it('shares non-mode slots across categories in payload order at the cap', () => {
    const payload = capProfileLinkInputs([
      { platform: 'spotify', url: 'https://open.spotify.com/artist/1' },
      { platform: 'apple_music', url: 'https://music.apple.com/us/artist/1' },
      { platform: 'soundcloud', url: 'https://soundcloud.com/artist-1' },
      { platform: 'bandcamp', url: 'https://artist.bandcamp.com' },
      { platform: 'instagram', url: 'https://instagram.com/artist' },
      { platform: 'website', url: 'https://example.com/site' },
      { platform: 'venmo', url: 'https://venmo.com/artist' },
    ]);

    expect(payload).toHaveLength(6);
    expect(payload.map(link => link.platform)).toEqual([
      'spotify',
      'apple_music',
      'soundcloud',
      'bandcamp',
      'instagram',
      'website',
    ]);
  });
});

describe('context-aware link ordering', () => {
  it('prioritizes source platform link first when detected', () => {
    const links = [
      createLink('1', 'twitter', 'https://x.com/artist'),
      createLink('2', 'instagram', 'https://instagram.com/artist'),
      createLink('3', 'youtube', 'https://youtube.com/@artist'),
    ];

    const result = getContextAwareLinks(links, 'instagram');
    expect(result.map(link => link.platform)).toEqual([
      'instagram',
      'twitter',
      'youtube',
    ]);
  });

  it('caps header social links at four high-priority platforms and excludes the source platform', () => {
    const links = [
      createLink('1', 'twitter', 'https://x.com/artist'),
      createLink('2', 'instagram', 'https://instagram.com/artist'),
      createLink('3', 'youtube', 'https://youtube.com/@artist'),
      createLink('4', 'tiktok', 'https://tiktok.com/@artist'),
    ];

    const result = getHeaderSocialLinks(
      links,
      undefined,
      undefined,
      'instagram'
    );

    expect(result.map(link => link.platform)).toEqual([
      'tiktok',
      'youtube',
      'twitter',
    ]);
  });
});
