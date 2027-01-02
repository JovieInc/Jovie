import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Summer card producers', () => {
  const PRODUCERS = [
    'app/api/internal/ovie/summer-cards/route.ts',
    'lib/claim/claim-verification-review.server.ts',
    'lib/customer-voice/reply.server.ts',
    'lib/founder-welcome/server.ts',
    'lib/ovie/design-candidates.server.ts',
    'lib/recovery/server.ts',
  ];

  it.each(PRODUCERS)('%s files through the inbox push', path => {
    const source = readFileSync(join(process.cwd(), path), 'utf8');
    expect(source).toContain('fileSummerCard(');
    expect(source).not.toMatch(/\bsubmitSummerCard\b/u);
  });

  it('does not treat a replayed Summer card as a successful draft revision', () => {
    const source = readFileSync(
      join(process.cwd(), 'lib/ovie/summer-card-filing.server.ts'),
      'utf8'
    );
    const start = source.indexOf(
      'export async function reviseCustomerVoiceReplySummerCard'
    );
    const next = source.indexOf('\nexport async function', start + 1);
    const fn = source.slice(start, next === -1 ? undefined : next);
    expect(fn).toContain("filed.outcome !== 'created'");
    expect(fn).not.toMatch(/filed\.outcome === 'replayed'/u);
    expect(fn.indexOf('fileSummerCard(')).toBeLessThan(
      fn.indexOf('decideSummerCard(')
    );
  });
});

describe('Summer card writes keep the inbox in step', () => {
  const WRITES = [
    'submitSummerCard',
    'decideSummerCard',
    'supersedeSummerCard',
    'applySummerCardDefaults',
  ];
  // The inbox's own decide path is injected and closes the item itself; the
  // founder's Summer route records the answer on the queue right after.
  const ALLOWED = new Set([
    'lib/ovie/summer-card-filing.server.ts',
    'app/api/ovie/summer-cards/[id]/decision/route.ts',
  ]);

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return name === 'node_modules' ? [] : sources(path);
      }
      return /\.tsx?$/u.test(name) && !/\.test\.tsx?$/u.test(name)
        ? [path]
        : [];
    });
  }

  it('only the filing module and the founder route write cards directly', () => {
    const root = process.cwd();
    const offenders = ['app', 'lib']
      .flatMap(dir => sources(join(root, dir)))
      .filter(path => {
        const source = readFileSync(path, 'utf8');
        const imports = source.matchAll(
          /import\s*\{([^}]*)\}\s*from\s*['"][^'"]*summer-cards\.server['"]/gu
        );
        return [...imports].some(([, names]) =>
          WRITES.some(name =>
            new RegExp(`\\b${name}\\b`, 'u').test(names ?? '')
          )
        );
      })
      .map(path => relative(root, path))
      .filter(path => !ALLOWED.has(path));
    expect(offenders).toEqual([]);
  });
});
