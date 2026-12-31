#!/usr/bin/env node
/**
 * Stable fingerprint of Playwright's apt package list for a browser on this
 * runner image family. Used in Actions cache keys for cached .deb installs.
 */
import { createHash } from 'node:crypto';
import { listPlaywrightBrowserSystemPackages } from './playwright-browser-system-deps-packages.mjs';

const browser = process.argv[2];
if (!browser || !/^[a-z-]+$/.test(browser)) {
  console.error(
    'usage: playwright-browser-system-deps-fingerprint.mjs <browser>'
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

const digest = createHash('sha256')
  .update(packages.sort().join('\n'))
  .digest('hex')
  .slice(0, 16);

process.stdout.write(digest);
