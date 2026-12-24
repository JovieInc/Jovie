import { describe, expect, it } from 'vitest';
import {
  RECORDED_ROUTES,
  toRecordedAddress,
  toRecordedReferrer,
} from './recorded-address';

const CODE = 'Zx9PrivateCode42';

describe('toRecordedAddress', () => {
  it.each(
    Object.entries(RECORDED_ROUTES)
      .filter(([, rule]) => rule === 'redact')
      .map(([pattern]) => pattern)
  )('records the page type of %s and never its value', pattern => {
    const path = pattern.replace(/\[[^\]]+\]/g, CODE);
    expect(toRecordedAddress(path)).toBe(pattern);
    expect(toRecordedAddress(`https://jov.ie${path}?utm_source=x`)).toBe(
      `https://jov.ie${pattern}?utm_source=x`
    );
  });

  it.each([
    `/DROP/${CODE}`,
    `//drop//${CODE}/`,
    `/%64rop/${CODE}`,
    `/drop%2F${CODE}`,
    `/%2564rop/${CODE}`,
    `/drop%252F${CODE}`,
    `/drop%20/${CODE}`,
    `/drop./${CODE}`,
    `/drop;v=1/${CODE}`,
    `/drop/;${CODE}`,
    `/drop/${CODE}/extra`,
    `/drop/${CODE}#${CODE}`,
  ])('is not bypassed by a malformed address: %s', path => {
    expect(toRecordedAddress(path)).toBe('/drop/[token]');
  });

  it.each([
    'token',
    'session_id',
    'state',
    'sig',
    'code',
    't',
    'h',
    'redirect_url',
    'anything_new',
  ])('drops the %s query value', name => {
    expect(
      toRecordedAddress(`/artist?utm_source=ig&${name}=${CODE}&mode=tour`)
    ).toBe('/artist?utm_source=ig&mode=tour');
  });

  it('keeps the claim flag but not a claim code', () => {
    expect(toRecordedAddress('/artist?claim=1')).toBe('/artist?claim=1');
    expect(toRecordedAddress(`/artist?claim=${CODE}`)).toBe('/artist');
  });

  it.each([
    '/',
    '/artist',
    '/artist/my-release',
    '/artist/my-release/track-one?utm_source=a%20b&utm_content=c+d',
    '/a/artist/cover-art',
    '/pricing?plan=pro&interval=month',
    '/claim',
    '/claim/start?utm_campaign=x',
    '/start',
    'https://jov.ie/artist?mode=tour',
  ])('leaves a public address unchanged: %s', address => {
    expect(toRecordedAddress(address)).toBe(address);
  });

  it.each(['fbclid', 'gclid', 'gbraid', 'wbraid', 'ttclid'])(
    'keeps the %s ad click id only when asked',
    name => {
      const address = `/artist?${name}=abc`;
      expect(toRecordedAddress(address)).toBe('/artist');
      expect(toRecordedAddress(address, { keepAdClickIds: true })).toBe(
        address
      );
    }
  );

  it.each([undefined, null, '', 'artist', 'javascript:alert(1)', 'https://'])(
    'records nothing for an unreadable address: %s',
    address => {
      expect(toRecordedAddress(address)).toBeUndefined();
    }
  );
});

describe('toRecordedReferrer', () => {
  it('records the site only', () => {
    expect(toRecordedReferrer('https://www.google.com/')).toBe(
      'https://www.google.com/'
    );
    expect(toRecordedReferrer(`https://jov.ie/drop/${CODE}?t=${CODE}`)).toBe(
      'https://jov.ie/'
    );
    expect(toRecordedReferrer(`https://${CODE}@example.com/x`)).toBe(
      'https://example.com/'
    );
    expect(
      toRecordedReferrer(`android-app://com.google.android.gm/${CODE}`)
    ).toBe('android-app://com.google.android.gm/');
    expect(toRecordedReferrer(`data:text/plain,${CODE}`)).toBeUndefined();
    expect(toRecordedReferrer(undefined)).toBeUndefined();
  });
});
