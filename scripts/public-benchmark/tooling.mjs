import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Lighthouse and Playwright, as pinned by the web app. */
export function resolveTooling() {
  const webDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../apps/web'
  );
  const webRequire = createRequire(join(webDir, 'package.json'));
  const lhciRequire = createRequire(
    webRequire.resolve('@lhci/cli/package.json')
  );
  const lighthousePkg = lhciRequire.resolve('lighthouse/package.json');
  const playwright = webRequire('playwright');
  return {
    lighthouseCli: join(dirname(lighthousePkg), 'cli/index.js'),
    lighthouseVersion: lhciRequire('lighthouse/package.json').version,
    playwright,
    chromePath: playwright.chromium.executablePath(),
  };
}
