import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMAIL_SIGNATURE_ICON_BASE_PATH } from '@/lib/email-signature/icon-path';

/**
 * New signatures carry no icons, but every signature copied before that change
 * loads these files from jov.ie each time someone opens the email. Deleting
 * one leaves a broken image in mail we can't edit.
 */
const V1_ICONS = [
  'allmusic',
  'amazon',
  'amazonmusic',
  'anghami',
  'apple',
  'applemusic',
  'audiomack',
  'bandcamp',
  'beatport',
  'behance',
  'boomplay',
  'deezer',
  'discogs',
  'discord',
  'dribbble',
  'email',
  'facebook',
  'genius',
  'github',
  'iheartradio',
  'instagram',
  'jiosaavn',
  'jovie',
  'line',
  'linemusic',
  'linkedin',
  'mail',
  'medium',
  'musicbrainz',
  'napster',
  'neteasemusic',
  'onlyfans',
  'pandora',
  'patreon',
  'phone',
  'pinterest',
  'qobuz',
  'qqmusic',
  'quora',
  'reddit',
  'rumble',
  'shazam',
  'signal',
  'snapchat',
  'songkick',
  'soundcloud',
  'spotify',
  'substack',
  'telegram',
  'threads',
  'tidal',
  'tiktok',
  'traxsource',
  'tumblr',
  'twitch',
  'twitter',
  'venmo',
  'viber',
  'vimeo',
  'vk',
  'website',
  'whatsapp',
  'x',
  'youtube',
  'youtubemusic',
];

describe('v1 email signature icons', () => {
  it.each(V1_ICONS)('keeps %s.png online', key => {
    expect(
      existsSync(
        path.join(
          process.cwd(),
          'public',
          EMAIL_SIGNATURE_ICON_BASE_PATH,
          `${key}.png`
        )
      )
    ).toBe(true);
  });
});
