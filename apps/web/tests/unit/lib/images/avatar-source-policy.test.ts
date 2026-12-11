import { describe, expect, it } from 'vitest';
import {
  buildAvatarAllowedHostnames,
  resolveAvatarImageUrl,
} from '@/lib/images/avatar-source-policy';

const production = {
  appUrl: 'https://jov.ie',
  profileHostname: 'jov.ie',
  isProduction: true,
} as const;

const development = { ...production, isProduction: false } as const;

function resolve(
  policy: typeof production | typeof development,
  imageUrl: string
): string {
  return resolveAvatarImageUrl({ ...policy, imageUrl });
}

describe('remote avatar source policy', () => {
  describe('production', () => {
    it('accepts an HTTPS avatar from an allowlisted OAuth CDN', () => {
      expect(
        resolve(production, 'https://lh3.googleusercontent.com/a/avatar=s96')
      ).toBe('https://lh3.googleusercontent.com/a/avatar=s96');
    });

    it('accepts an HTTPS avatar from the app host', () => {
      expect(resolve(production, 'https://jov.ie/profile/avatar.png')).toBe(
        'https://jov.ie/profile/avatar.png'
      );
    });

    it.each([
      ['plain HTTP', 'http://lh3.googleusercontent.com/a/avatar'],
      ['HTTP on localhost', 'http://localhost:3000/avatar.png'],
      ['HTTP on loopback', 'http://127.0.0.1:3000/avatar.png'],
      ['a non-HTTP scheme', 'file:///etc/passwd'],
      ['a data URL', 'data:image/png;base64,AAAA'],
    ])('refuses %s', (_name, imageUrl) => {
      expect(() => resolve(production, imageUrl)).toThrow(
        'Invalid avatar image URL protocol'
      );
    });

    it.each([
      ['localhost over HTTPS', 'https://localhost/avatar.png'],
      ['loopback over HTTPS', 'https://127.0.0.1/avatar.png'],
      ['IPv6 loopback over HTTPS', 'https://[::1]/avatar.png'],
      ['an unlisted host', 'https://attacker.example/avatar.png'],
    ])('refuses %s', (_name, imageUrl) => {
      expect(() => resolve(production, imageUrl)).toThrow(
        'Avatar image host is not allowed'
      );
    });

    it('keeps loopback out of the allowed host set', () => {
      const allowed = buildAvatarAllowedHostnames(production);
      expect(allowed.has('localhost')).toBe(false);
      expect(allowed.has('127.0.0.1')).toBe(false);
      expect([...allowed].sort()).toEqual(['jov.ie']);
    });
  });

  describe('development', () => {
    it('accepts HTTP on localhost', () => {
      expect(resolve(development, 'http://localhost:3000/avatar.png')).toBe(
        'http://localhost:3000/avatar.png'
      );
    });

    it('accepts HTTP on loopback', () => {
      expect(resolve(development, 'http://127.0.0.1:3000/avatar.png')).toBe(
        'http://127.0.0.1:3000/avatar.png'
      );
    });

    it('still refuses an unlisted host', () => {
      expect(() =>
        resolve(development, 'http://attacker.example/avatar.png')
      ).toThrow('Avatar image host is not allowed');
    });

    it('includes the loopback names in the allowed host set', () => {
      const allowed = buildAvatarAllowedHostnames(development);
      expect(allowed.has('localhost')).toBe(true);
      expect(allowed.has('127.0.0.1')).toBe(true);
      expect(allowed.has('[::1]')).toBe(true);
    });
  });

  it('rejects a value that is not a URL', () => {
    expect(() => resolve(production, 'not a url')).toThrow(
      'Invalid avatar image URL'
    );
  });

  it('normalizes a profile hostname that carries a protocol and port', () => {
    const allowed = buildAvatarAllowedHostnames({
      appUrl: undefined,
      profileHostname: 'https://profiles.jov.ie:8443',
      isProduction: true,
    });
    expect([...allowed]).toEqual(['profiles.jov.ie']);
  });

  it('tolerates an unparseable app URL', () => {
    const allowed = buildAvatarAllowedHostnames({
      appUrl: 'not-a-url',
      profileHostname: undefined,
      isProduction: true,
    });
    expect([...allowed]).toEqual([]);
  });
});
