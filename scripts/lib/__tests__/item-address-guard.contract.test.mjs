import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { expressions, scan, scannable } from '../../item-address-guard.mjs';
import { tighten, violations } from '../../price-literal-guard.mjs';

describe('item address guard', () => {
  it.each([
    '${BASE_URL}/${artist}',
    'https://jov.ie/artist',
    '${baseUrl}/${username}/${slug}',
    '/${username}/${slug}',
    '/${artist}/merch/${id}',
    '/s/${code}',
    '/p/${token}',
    '/a/${artist}',
    '/l/${code}',
    '/drop/${token}',
    '/e/event',
    '/r/${slug}',
    '/s/\\(code)',
    'https://jov.ie/\\(artist)',
  ])('catches %s', input => {
    expect(expressions('"' + input + '"').length).toBe(1);
  });
  it('ignores comments, fixed pages and outbound hops', () => {
    expect(
      expressions(
        '// https://jov.ie/user\n/* "/s/${code}" */ "https://jov.ie/support" "${BASE_URL}/legal/privacy" "https://jov.ie/changelog" "${BASE_URL}/out/${id}"'
      )
    ).toEqual([]);
  });
  it.each([
    'web/app/a.ts',
    'web/components/b.tsx',
    'web/lib/c.js',
    'web/hooks/d.ts',
    'ios/Jovie/E.swift',
    'ios/JovieMac/F.swift',
    'macos/MenuMonitor/G.swift',
    'desktop/src/H.ts',
  ])('guards %s', file => expect(scannable('apps/' + file)).toBe(true));
  it.each([
    'web/lib/library/item-link.ts',
    'web/app/a.test.ts',
    'web/lib/__tests__/b.ts',
    'ios/JovieTests/Fixture.swift',
    'ios/Packages/Core/Tests/A.swift',
  ])('skips %s', file => expect(scannable('apps/' + file)).toBe(false));
  it('grandfathers only the same expressions and only lowers allowances', () => {
    const root = mkdtempSync(join(tmpdir(), 'addresses-'));
    const file = 'apps/web/lib/caller.ts';
    try {
      mkdirSync(join(root, 'apps/web/lib'), { recursive: true });
      const read = value => {
        writeFileSync(join(root, file), value);
        return scan(root, [file]);
      };
      const old = read('"/s/${code}"');
      expect(violations(old, old)).toEqual([]);
      const extra = read('"/s/${code}" + "/s/${code}"');
      expect(violations(extra, old)).toHaveLength(1);
      expect(tighten(extra, old)).toEqual(old);
      const changed = read('"/p/${token}"');
      expect(violations(changed, old)).toHaveLength(1);
      expect(tighten(changed, old)).toEqual({});
      expect(violations({}, old)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
