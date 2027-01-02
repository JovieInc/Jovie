/**
 * Playwright's apt package names for a browser on this runner image family.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(repoRoot, 'apps/web/package.json'));

export function ubuntuPlaywrightPlatform() {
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

export function listPlaywrightBrowserSystemPackages(browser) {
  if (!browser || !/^[a-z-]+$/.test(browser)) {
    throw new Error(
      'browser must be a lowercase name such as chromium or webkit'
    );
  }
  const platform = ubuntuPlaywrightPlatform();
  const coreBundle = readFileSync(resolveCoreBundlePath(), 'utf8');
  return extractPackageList(coreBundle, platform, browser);
}
