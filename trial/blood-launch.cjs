// Preload: every chromium.launch() in the test runner connects to Blood Browser instead.
const { createRequire } = require('node:module');
const { realpathSync } = require('node:fs');
const { join } = require('node:path');
try {
  const at = realpathSync(join(process.cwd(), 'node_modules/@playwright/test/package.json'));
  const pw = createRequire(at).resolve('playwright/package.json');
  const { chromium } = createRequire(pw)('playwright-core');
  chromium.launch = () => chromium.connectOverCDP(process.env.BLOOD_CDP);
  if (process.env.BLOOD_PATCH_LOG) console.error('blood-launch: patched');
} catch (error) {
  console.error('blood-launch failed', error);
  process.exit(97);
}
