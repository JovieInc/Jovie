const { createRequire } = require('node:module');
const test = createRequire(require.resolve('@playwright/test/package.json'));
const pw = createRequire(test.resolve('playwright/package.json'));
const { chromium } = pw('playwright-core');
chromium.launch = () =>
  chromium.connectOverCDP(process.env.BLOOD_CDP, { timeout: 5000 });
