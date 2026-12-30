import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const webRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..'
);
const marketingSitemapCacheFile = path.join(
  webRoot,
  'test-results',
  'marketing-sitemap-locations.json'
);
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
  rmSync(marketingSitemapCacheFile, { force: true });
});

function fixturePublicDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'heading-matrix-public-'));
  tempDirs.push(dir);
  writeFileSync(
    path.join(dir, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://jov.ie/sitemap-0.xml</loc></sitemap>
</sitemapindex>`
  );
  writeFileSync(
    path.join(dir, 'sitemap-0.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://jov.ie/pricing</loc></url>
</urlset>`
  );
  return dir;
}

describe('heading matrix CI scripts', () => {
  it('write-marketing-sitemap-locations-cache.ts snapshots public sitemap paths', () => {
    const publicDir = fixturePublicDir();
    const run = spawnSync(
      'pnpm',
      [
        'exec',
        'tsx',
        'scripts/write-marketing-sitemap-locations-cache.ts',
        publicDir,
      ],
      { cwd: webRoot, encoding: 'utf8' }
    );
    expect(run.status, run.stderr || run.stdout).toBe(0);
    const cache = JSON.parse(readFileSync(marketingSitemapCacheFile, 'utf8'));
    expect(cache).toEqual(['/pricing']);
  });

  it('write-pr-heading-matrix-env.ts exports PR scope and route list', () => {
    const workspace = mkdtempSync(path.join(os.tmpdir(), 'pr-heading-env-'));
    tempDirs.push(workspace);
    const visualOut = path.join(workspace, 'pr-visual-artifacts');
    mkdirSync(visualOut, { recursive: true });
    writeFileSync(
      path.join(visualOut, 'routing.json'),
      JSON.stringify({ routes: ['/about'] })
    );
    writeFileSync(
      path.join(workspace, 'changed-files.txt'),
      'apps/web/app/(marketing)/launch/page.tsx\n'
    );
    const envFile = path.join(workspace, 'github.env');
    const run = spawnSync(
      'pnpm',
      ['exec', 'tsx', 'scripts/write-pr-heading-matrix-env.ts'],
      {
        cwd: webRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          PR_VISUAL_OUT: visualOut,
          RUNNER_TEMP: workspace,
          GITHUB_ENV: envFile,
        },
      }
    );
    expect(run.status, run.stderr || run.stdout).toBe(0);
    const env = readFileSync(envFile, 'utf8');
    expect(env).toContain('MARKETING_HEADING_MATRIX_SCOPE=pr');
    const match = env.match(/MARKETING_HEADING_MATRIX_ROUTES=(.+)/);
    expect(match).toBeTruthy();
    const routes = JSON.parse(match![1]!) as string[];
    expect(routes).toEqual(
      expect.arrayContaining([
        '/',
        '/pricing',
        '/download',
        '/about',
        '/launch',
      ])
    );
  });
});
