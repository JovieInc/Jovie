import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = path.resolve(__dirname, '../../..');

const ALLOWED_HOMEPAGE_POSTER_HERO_IMPORT_SUFFIXES = [
  'components/homepage/HomepagePosterHero.tsx',
  'components/homepage/HomepagePosterHero.test.tsx',
  'components/homepage/HomepagePosterHero.stories.tsx',
] as const;

function walkTsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const rel = path.relative(webRoot, full).replaceAll('\\', '/');
    if (rel.includes('node_modules') || rel.includes('.next')) continue;
    const st = statSync(full);
    if (st.isDirectory()) walkTsFiles(full, out);
    else if (/\.(?:tsx?|jsx?)$/.test(entry)) out.push(rel);
  }
  return out;
}

describe('HomepagePosterHero import ratchet', () => {
  it('allows the deprecated re-export only inside its own module files', () => {
    const importPattern =
      /import\s+(?:type\s+)?[{][^}]*HomepagePosterHero|from\s+['"][^'"]*HomepagePosterHero/;
    const offenders: string[] = [];
    for (const file of walkTsFiles(webRoot)) {
      const source = readFileSync(path.join(webRoot, file), 'utf8');
      if (!importPattern.test(source)) continue;
      const allowed = ALLOWED_HOMEPAGE_POSTER_HERO_IMPORT_SUFFIXES.some(
        suffix => file.endsWith(suffix)
      );
      if (!allowed) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});
