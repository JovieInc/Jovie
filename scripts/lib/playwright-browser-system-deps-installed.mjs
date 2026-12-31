#!/usr/bin/env node
/**
 * Exit 0 when every Playwright apt package for a browser is installed (dpkg).
 * Used in CI instead of install-deps --dry-run alone, which can succeed without
 * probing local package state on some Playwright code paths.
 */
import { spawnSync } from 'node:child_process';
import { listPlaywrightBrowserSystemPackages } from './playwright-browser-system-deps-packages.mjs';

const browser = process.argv[2];
if (!browser) {
  console.error(
    'usage: playwright-browser-system-deps-installed.mjs <browser>'
  );
  process.exit(2);
}

let packages;
try {
  packages = listPlaywrightBrowserSystemPackages(browser);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

const missing = [];
for (const pkg of packages) {
  const result = spawnSync('dpkg-query', ['-W', '-f=${Status}', pkg], {
    encoding: 'utf8',
  });
  if (result.status !== 0 || result.stdout.trim() !== 'install ok installed') {
    missing.push(pkg);
  }
}

if (missing.length) {
  console.error(
    `Missing ${missing.length}/${packages.length} Playwright ${browser} system packages (dpkg):`
  );
  for (const pkg of missing.sort()) {
    console.error(`  ${pkg}`);
  }
  process.exit(1);
}

process.stdout.write(
  `All ${packages.length} Playwright ${browser} system packages are installed.\n`
);
