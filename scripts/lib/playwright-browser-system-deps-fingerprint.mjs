#!/usr/bin/env node
/**
 * Stable fingerprint of Playwright's apt package list for a browser on this
 * runner image family. Used in Actions cache keys for cached .deb installs.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(repoRoot, 'apps/web/package.json'));

const browser = process.argv[2];
if (!browser || !/^[a-z-]+$/.test(browser)) {
  console.error(
    'usage: playwright-browser-system-deps-fingerprint.mjs <browser>'
  );
  process.exit(2);
}

function ubuntuPlaywrightPlatform() {
  if (process.env.PLAYWRIGHT_DEPS_PLATFORM) {
    return process.env.PLAYWRIGHT_DEPS_PLATFORM;
  }
  try {
    const release = readFileSync('/etc/os-release', 'utf8');
    const id = release.match(/^ID=(.+)$/m)?.[1]?.replace(/"/g, '');
    const versionId = release
      .match(/^VERSION_ID=(.+)$/m)?.[1]
      ?.replace(/"/g, '');
    if (id === 'ubuntu' && versionId) return `ubuntu${versionId}-x64`;
  } catch {
    // non-Ubuntu dev VMs fall through
  }
  const imageOs = process.env.ImageOS ?? '';
  const major = imageOs.match(/^ubuntu(\d+)$/i)?.[1];
  if (major) return `ubuntu${major}.04-x64`;
  return 'ubuntu24.04-x64';
}

function resolveCoreBundlePath() {
  const playwrightPkg = require.resolve('playwright/package.json', {
    paths: [join(repoRoot, 'apps/web')],
  });
  const playwrightCorePkg = require.resolve('playwright-core/package.json', {
    paths: [dirname(playwrightPkg)],
  });
  return join(dirname(playwrightCorePkg), 'lib/coreBundle.js');
}

function extractPackageList(coreBundleSource, platform, browserName) {
  const platformRe = new RegExp(
    `"${platform.replace(/\./g, '\\.')}"\\s*:\\s*\\{[\\s\\S]*?${browserName}:\\s*\\[([\\s\\S]*?)\\]`,
    'm'
  );
  const match = coreBundleSource.match(platformRe);
  if (!match) {
    throw new Error(
      `No ${browserName} package list for platform ${platform} in playwright-core`
    );
  }
  const names = [...match[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  if (!names.length) throw new Error(`Empty ${browserName} package list`);
  return names;
}

const platform = ubuntuPlaywrightPlatform();
const coreBundle = readFileSync(resolveCoreBundlePath(), 'utf8');
const packages = extractPackageList(coreBundle, platform, browser);
const digest = createHash('sha256')
  .update(packages.sort().join('\n'))
  .digest('hex')
  .slice(0, 16);

process.stdout.write(digest);
