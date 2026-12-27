import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import {
  appendSourceLinkCode,
  currentSourceLinkCode,
} from '@/lib/audience/source-link-code';

afterEach(() => vi.unstubAllGlobals());

describe('tracked link codes', () => {
  it('reaches our page, and a comment reply shows it to returning fans', () => {
    const song = `${BASE_URL}/artist/song?utm_source=x`;
    expect(
      appendSourceLinkCode(song, { code: 'abc', sourceType: 'comment_reply' })
    ).toBe(`${song}&via=abc&noredirect=1`);
    expect(appendSourceLinkCode(song, { code: 'abc', sourceType: 'qr' })).toBe(
      `${song}&via=abc`
    );
  });

  it('stays off other sites', () => {
    expect(
      appendSourceLinkCode('https://example.com/x', {
        code: 'abc',
        sourceType: 'comment_reply',
      })
    ).toBe('https://example.com/x');
  });

  it('reads the code back from the page a fan opened', () => {
    expect(currentSourceLinkCode()).toBeUndefined();
    vi.stubGlobal('location', { search: '?via=abc' });
    expect(currentSourceLinkCode()).toBe('abc');
  });
});
