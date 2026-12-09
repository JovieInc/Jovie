import { describe, expect, it } from 'vitest';
import {
  canonicalIdentity,
  detectPlatform,
  detectPlatformByHost,
  normalizeUrl,
} from '@/lib/utils/platform-detection';

describe('Platform Detection', () => {
  describe('Beatport destinations (Tim White dogfood)', () => {
    it('recognizes the verified artist profile as a DSP', () => {
      const link = detectPlatform(
        'https://www.beatport.com/artist/tim-white/410907'
      );
      expect(link.isValid).toBe(true);
      expect(link.platform).toMatchObject({ id: 'beatport', category: 'dsp' });
    });

    it('uses the exact artist ID rather than a same-name slug', () => {
      const original = detectPlatform(
        'https://www.beatport.com/artist/tim-white/410907'
      );
      const renamed = detectPlatform(
        'https://www.beatport.com/artist/renamed/410907'
      );
      const namesake = detectPlatform(
        'https://www.beatport.com/artist/tim-white/999999'
      );
      expect(canonicalIdentity(original)).toBe(canonicalIdentity(renamed));
      expect(canonicalIdentity(original)).not.toBe(canonicalIdentity(namesake));
    });

    it.each([
      'https://beatport.com.evil.test/artist/tim-white/410907',
      'https://evil.test/beatport.com/artist/tim-white/410907',
      'https://www.beatport.com/search?q=Tim+White',
      'https://www.beatport.com/artist/tim-white',
    ])('rejects a noncanonical destination: %s', url => {
      expect(detectPlatform(url).isValid).toBe(false);
    });
  });
  describe('Subs public creator profiles', () => {
    it('produces a public destination and one identity across URL variants', () => {
      const link = detectPlatform('subs.com/An.Artist/');
      const variant = detectPlatform(
        'https://www.subs.com/an.artist?utm_source=share#profile'
      );
      expect(link).toMatchObject({
        normalizedUrl: 'https://subs.com/an.artist',
        platform: { id: 'subs', name: 'Subs', category: 'social' },
        suggestedTitle: 'Subs',
        isValid: true,
      });
      expect(detectPlatformByHost(link.normalizedUrl)?.id).toBe('subs');
      expect(variant.normalizedUrl).toBe(link.normalizedUrl);
      expect(canonicalIdentity(variant)).toBe('subs:an.artist');
      expect(canonicalIdentity(variant)).toBe(canonicalIdentity(link));
      expect(canonicalIdentity(detectPlatform('subs.com/someone-else'))).toBe(
        'subs:someone-else'
      );
    });

    it.each([
      'https://subs.com',
      'https://subs.com/Account',
      'https://subs.com/settings',
      'https://subs.com/help',
      'https://subs.com/sso',
      'https://subs.com/artist?token=private',
      'https://subs.com/artist/posts',
      'https://subs.com/artist/../another',
      'https://subs.com//artist',
      'https://subs.com/%61rtist',
      'https://pro.subs.com/artist',
      'https://support.subs.com/artist',
      'https://subs.com.evil.test/artist',
      'https://evil.test/subs.com/artist',
      'https://subs.com@evil.test/artist',
      'https://user@subs.com/artist',
      'https://subs.com:443/artist',
      'http://subs.com/artist',
      'subs,com/artist',
    ])('does not recognize %s as a public creator profile', url => {
      expect(detectPlatform(url)).toMatchObject({
        isValid: false,
        platform: { id: 'website' },
      });
      expect(detectPlatformByHost(url)).toBeNull();
    });
  });

  describe('Unsafe inputs', () => {
    it('rejects dangerous schemes', () => {
      const inputs = [
        'javascript:alert(1)',
        'data:text/html;base64,abc',
        'vbscript:msgbox("x")',
      ];
      inputs.forEach(input => {
        const detected = detectPlatform(input);
        expect(detected.isValid).toBe(false);
      });
    });

    it('rejects encoded control characters', () => {
      const inputs = ['%0d%0ahttps://x.com/evil', 'https://example.com/%0A'];
      inputs.forEach(input => {
        const detected = detectPlatform(input);
        expect(detected.isValid).toBe(false);
      });
    });

    it('normalizeUrl throws away dangerous inputs and returns original string', () => {
      const input = 'javascript:alert(1)';
      expect(normalizeUrl(input)).toBe(input);
    });

    it('rejects overly long URLs', () => {
      const longUrl = `https://x.com/${'a'.repeat(5000)}`;
      const detected = detectPlatform(longUrl);
      expect(detected.isValid).toBe(false);
    });
  });

  describe('Domain dot-fix normalization', () => {
    it('auto-inserts missing dot for common platforms', () => {
      const cases: Array<{ input: string; expectedPrefix: string }> = [
        {
          input: 'youtubecom/@username',
          expectedPrefix: 'https://youtube.com/',
        },
        {
          input: 'instagramcom/username',
          expectedPrefix: 'https://instagram.com/',
        },
        { input: 'tiktokcom/username', expectedPrefix: 'https://tiktok.com/' },
        { input: 'twitchtv/channel', expectedPrefix: 'https://twitch.tv/' },
        { input: 'venmocom/username', expectedPrefix: 'https://venmo.com/' },
      ];

      cases.forEach(({ input, expectedPrefix }) => {
        const result = normalizeUrl(input);
        expect(result.startsWith(expectedPrefix)).toBe(true);
      });
    });
  });
  describe('TikTok URL normalization', () => {
    it('should add @ symbol to TikTok handles when missing', () => {
      const testCases = [
        {
          input: 'tiktok.com/username',
          expected: 'https://tiktok.com/@username',
        },
        {
          input: 'https://tiktok.com/username',
          expected: 'https://tiktok.com/@username',
        },
        {
          input: 'https://www.tiktok.com/username',
          expected: 'https://www.tiktok.com/@username',
        },
      ];

      testCases.forEach(({ input, expected }) => {
        const result = normalizeUrl(input);
        expect(result).toBe(expected);
      });
    });

    it('should not add duplicate @ symbol to TikTok handles', () => {
      const testCases = [
        'https://tiktok.com/@username',
        'https://www.tiktok.com/@username',
        'tiktok.com/@username',
      ];

      testCases.forEach(input => {
        const result = normalizeUrl(input);
        expect(result).toContain('@username');
        // Should not have double @ symbols
        expect(result).not.toContain('@@');
      });
    });

    it('should detect TikTok platform correctly', () => {
      const testUrls = [
        'tiktok.com/username',
        'https://tiktok.com/@username',
        'https://www.tiktok.com/username',
      ];

      testUrls.forEach(url => {
        const detected = detectPlatform(url);
        expect(detected.platform.id).toBe('tiktok');
        expect(detected.platform.name).toBe('TikTok');
        expect(detected.isValid).toBe(true);
      });
    });

    it('should validate TikTok URLs with @ symbol', () => {
      const validUrls = [
        'https://tiktok.com/@username',
        'https://tiktok.com/@user.name',
        'https://tiktok.com/@user_name',
      ];

      validUrls.forEach(url => {
        const detected = detectPlatform(url);
        expect(detected.isValid).toBe(true);
      });
    });

    it('should generate correct suggested title for TikTok handles', () => {
      const testCases = [
        {
          input: 'tiktok.com/username',
          expectedTitle: 'TikTok (@username)',
        },
        {
          input: 'https://tiktok.com/@existing',
          expectedTitle: 'TikTok (@existing)',
        },
      ];

      testCases.forEach(({ input, expectedTitle }) => {
        const detected = detectPlatform(input);
        expect(detected.suggestedTitle).toBe(expectedTitle);
      });
    });
  });

  describe('Twitch and OnlyFans detection', () => {
    it('detects Twitch profiles and validates format', () => {
      const urls = [
        'twitch.tv/streamer123',
        'https://www.twitch.tv/streamer_456/',
      ];

      urls.forEach(url => {
        const detected = detectPlatform(url);
        expect(detected.platform.id).toBe('twitch');
        expect(detected.isValid).toBe(true);
      });
    });

    it('detects OnlyFans profiles and validates format', () => {
      const urls = [
        'onlyfans.com/creator.name',
        'https://www.onlyfans.com/creator_name',
      ];

      urls.forEach(url => {
        const detected = detectPlatform(url);
        expect(detected.platform.id).toBe('onlyfans');
        expect(detected.isValid).toBe(true);
      });
    });
  });

  describe('Linktree detection', () => {
    it('detects linktree hosts and normalizes URL', () => {
      const url = 'linktr.ee/example';
      const detected = detectPlatform(url);
      expect(detected.platform.id).toBe('linktree');
      expect(detected.normalizedUrl).toContain('https://linktr.ee/example');
      expect(detected.isValid).toBe(true);
    });
  });

  describe('Host-only detection', () => {
    it('recognizes known hosts even when the full URL would fail platform validation', () => {
      const platform = detectPlatformByHost(
        'https://open.spotify.com/weird/path/that-still-identifies-host'
      );

      expect(platform?.id).toBe('spotify');
    });

    it('recognizes Bandsintown and Wikidata hosts', () => {
      expect(
        detectPlatformByHost('https://www.bandsintown.com/a/test-artist')?.id
      ).toBe('bandsintown');
      expect(
        detectPlatformByHost('https://www.wikidata.org/wiki/Q42')?.id
      ).toBe('wikidata');
    });

    it('detects LINE MUSIC before the LINE messenger domain rule', () => {
      // music.line.me is the LINE MUSIC streaming DSP; the bare line.me
      // pattern must not swallow it into the messenger platform.
      expect(
        detectPlatformByHost(
          'https://music.line.me/webapp/artist/mi000000000ccf81e3'
        )?.id
      ).toBe('line_music');
      // Plain line.me links still resolve to the messenger.
      expect(detectPlatformByHost('https://line.me/R/ti/p/@test')?.id).toBe(
        'line'
      );
    });
  });
});
