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
import {
  runWriteMarketingSitemapLocationsCacheFromArgv,
  writeMarketingSitemapLocationsCache,
} from '../../../scripts/write-marketing-sitemap-locations-cache';
import {
  appendPrHeadingMatrixEnv,
  resolveVisualArtifactsRoot,
  runWritePrHeadingMatrixEnvFromProcessEnv,
} from '../../../scripts/write-pr-heading-matrix-env';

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
  it('resolveVisualArtifactsRoot anchors repo-relative PR_VISUAL_OUT', () => {
    expect(
      resolveVisualArtifactsRoot('pr-visual-artifacts', '/workspace')
    ).toBe('/workspace/pr-visual-artifacts');
    expect(resolveVisualArtifactsRoot('/abs/out', '/workspace')).toBe(
      '/abs/out'
    );
  });

  it('writeMarketingSitemapLocationsCache snapshots public sitemap paths', () => {
    const publicDir = fixturePublicDir();
    const paths = writeMarketingSitemapLocationsCache(publicDir, webRoot);
    expect(paths).toEqual(['/pricing']);
    const cache = JSON.parse(readFileSync(marketingSitemapCacheFile, 'utf8'));
    expect(cache).toEqual(['/pricing']);
  });

  it('runWriteMarketingSitemapLocationsCacheFromArgv uses argv public dir', () => {
    const publicDir = fixturePublicDir();
    expect(
      runWriteMarketingSitemapLocationsCacheFromArgv([
        'node',
        'script',
        publicDir,
      ])
    ).toBe(0);
    const emptyCwd = mkdtempSync(
      path.join(os.tmpdir(), 'heading-matrix-empty-')
    );
    tempDirs.push(emptyCwd);
    const cwd = process.cwd();
    process.chdir(emptyCwd);
    try {
      expect(
        runWriteMarketingSitemapLocationsCacheFromArgv(['node', 'script'])
      ).toBe(1);
    } finally {
      process.chdir(cwd);
    }
  });

  it('appendPrHeadingMatrixEnv writes PR scope and route list', () => {
    const workspace = mkdtempSync(path.join(os.tmpdir(), 'pr-heading-env-'));
    tempDirs.push(workspace);
    const visualOut = path.join(workspace, 'pr-visual-artifacts');
    mkdirSync(visualOut, { recursive: true });
    writeFileSync(
      path.join(visualOut, 'routing.json'),
      JSON.stringify({ routes: ['/about'] })
    );
    const changedPath = path.join(workspace, 'changed-files.txt');
    writeFileSync(changedPath, 'apps/web/app/(marketing)/launch/page.tsx\n');
    const envFile = path.join(workspace, 'github.env');
    const routes = appendPrHeadingMatrixEnv({
      visualRoot: visualOut,
      changedFilesPath: changedPath,
      githubEnvPath: envFile,
    });
    const env = readFileSync(envFile, 'utf8');
    expect(env).toContain('MARKETING_HEADING_MATRIX_SCOPE=pr');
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

  it('runWritePrHeadingMatrixEnvFromProcessEnv requires CI env vars', () => {
    expect(runWritePrHeadingMatrixEnvFromProcessEnv({})).toBe(1);
    const workspace = mkdtempSync(path.join(os.tmpdir(), 'pr-heading-cli-'));
    tempDirs.push(workspace);
    const visualOut = path.join(workspace, 'pr-visual-artifacts');
    mkdirSync(visualOut, { recursive: true });
    writeFileSync(
      path.join(visualOut, 'routing.json'),
      JSON.stringify({ routes: [] })
    );
    writeFileSync(path.join(workspace, 'changed-files.txt'), '');
    const envFile = path.join(workspace, 'github.env');
    expect(
      runWritePrHeadingMatrixEnvFromProcessEnv({
        PR_VISUAL_OUT: 'pr-visual-artifacts',
        GITHUB_WORKSPACE: workspace,
        RUNNER_TEMP: workspace,
        GITHUB_ENV: envFile,
      })
    ).toBe(0);
  });
});
