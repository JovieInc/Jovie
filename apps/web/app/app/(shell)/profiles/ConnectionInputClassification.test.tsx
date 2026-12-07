import { describe, expect, it } from 'vitest';
import { classifyConnectionInput } from './connection-input';

describe('classifyConnectionInput', () => {
  it('normalizes and classifies a bare provider domain', () => {
    const result = classifyConnectionInput('Instagram.com/timwhite', [], 'Tim');

    expect(result.error).toBeNull();
    expect(result.candidate).toMatchObject({
      platformId: 'instagram',
      platformName: 'Instagram',
      url: 'https://instagram.com/timwhite',
    });
  });

  it('previews Subs as a public social destination with a canonical URL', () => {
    const result = classifyConnectionInput('Subs.com/Artist/?ref=share', []);
    expect(result.error).toBeNull();
    expect(result.candidate).toMatchObject({
      platformId: 'subs',
      platformName: 'Subs',
      category: 'social',
      url: 'https://subs.com/artist',
    });
    expect(result.suggestions).toEqual([]);
  });

  it.each([
    'https://subs.com/settings',
    'https://subs.com/creator/../artist',
    'https://subs.com:443/artist',
    'https://subs.com/artist?token=private',
    'https://pro.subs.com/sso',
    'HTTPS://pro.subs.com/sso',
  ])('does not preview a private or malformed Subs URL: %s', url => {
    expect(classifyConnectionInput(url, []).candidate).toBeNull();
  });

  it('offers ranked handle-capable platforms for an at-handle', () => {
    const result = classifyConnectionInput('@timwhite', [], 'Tim');

    expect(result.candidate).toBeNull();
    expect(result.suggestions.slice(0, 4).map(item => item.platformId)).toEqual(
      ['instagram', 'tiktok', 'youtube', 'twitter']
    );
    expect(result.suggestions[0]).toMatchObject({
      handle: '@timwhite',
      url: 'https://instagram.com/timwhite',
    });
  });

  it('fuzzy filters a platform-qualified username', () => {
    const result = classifyConnectionInput('insta timwhite', [], 'Tim');

    expect(result.suggestions[0]).toMatchObject({
      platformId: 'instagram',
      handle: '@timwhite',
    });
  });

  it('does not suggest a platform that already exists', () => {
    const result = classifyConnectionInput('@timwhite', ['instagram'], 'Tim');

    expect(result.suggestions.map(item => item.platformId)).not.toContain(
      'instagram'
    );
  });

  it('rejects credential-bearing URLs', () => {
    const credentialBearingUrl = [
      'https://user',
      'pass@instagram.com/timwhite',
    ].join(':');
    const result = classifyConnectionInput(credentialBearingUrl, [], 'Tim');

    expect(result.candidate).toBeNull();
    expect(result.error).toMatch(/without credentials/i);
  });
});
