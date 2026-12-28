import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  BeaconsDiscoveryAdapter,
  type DiscoverySourceAdapter,
  LayloDiscoveryAdapter,
  LinktreeDiscoveryAdapter,
} from '@/lib/leads/sources';

const web = fileURLToPath(new URL('../../../', import.meta.url));

describe('lead evidence never opens a link page', () => {
  it('makes no requests through any qualification or signal adapter', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Network forbidden'));
    try {
      const cases: [DiscoverySourceAdapter, string][] = [
        [new LinktreeDiscoveryAdapter(), 'https://linktr.ee/cobaltmeadow'],
        [new BeaconsDiscoveryAdapter(), 'https://beacons.ai/cobaltmeadow'],
        [new LayloDiscoveryAdapter(), 'https://laylo.com/cobaltmeadow'],
      ];
      for (const [adapter, url] of cases) {
        const results = await Promise.allSettled([
          adapter.qualify(url),
          adapter.extractSignals(url),
        ]);
        for (const result of results) {
          if (adapter.platform === 'linktree') {
            expect(result).toMatchObject({
              status: 'rejected',
              reason: { code: 'SOCIAL_HTML_DISABLED' },
            });
          } else {
            expect(result.status).toBe('fulfilled');
          }
        }
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('does not register a public-page harvesting command', () => {
    const manifest = JSON.parse(
      readFileSync(join(web, 'package.json'), 'utf8')
    );
    expect(manifest.scripts).not.toHaveProperty('leads:public-link-list');
    expect(existsSync(join(web, 'scripts/build-public-link-list.ts'))).toBe(
      false
    );
  });

  it('limits network calls to the fixed search, catalog and mail providers', () => {
    const callers: string[] = [];
    for (const root of ['lib/leads', 'app/api/admin/leads']) {
      for (const file of readdirSync(join(web, root), {
        encoding: 'utf8',
        recursive: true,
      })) {
        if (!/\.tsx?$/.test(file) || /\.(test|spec)\./.test(file)) continue;
        const path = join(root, file);
        const code = readFileSync(join(web, path), 'utf8');
        expect(code, path).not.toMatch(
          /fetch(?:Linktree|Laylo|Beacons|FullExtractionProfile)|cloudfront\.net|from ['"](?:node:https?|axios|undici|@\/lib\/http\/fetch)/
        );
        for (const match of code.matchAll(/\bfetch\s*\(\s*([^,\n]+)/g)) {
          callers.push(`${path}: ${match[1]}`);
        }
      }
    }
    expect(callers.sort()).toEqual([
      "lib/leads/google-cse.ts: 'https://api.exa.ai/search'",
      'lib/leads/google-cse.ts: url.toString()',
      'lib/leads/spotify-enrich-lead.ts: albumsUrl',
    ]);
    const search = readFileSync(join(web, 'lib/leads/google-cse.ts'), 'utf8');
    expect(search).toContain("new URL('https://serpapi.com/search.json')");
    expect(search.match(/redirect: 'error'/g)).toHaveLength(2);
    const catalog = readFileSync(
      join(web, 'lib/leads/spotify-enrich-lead.ts'),
      'utf8'
    );
    expect(catalog).toContain("redirect: 'error'");
    expect(catalog).toContain(
      'const albumsUrl = `${SPOTIFY_API_BASE}/artists/'
    );
  });
});
