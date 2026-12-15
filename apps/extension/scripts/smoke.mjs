import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../dist/', import.meta.url));
const fixtureUrl = 'https://workstation.awal.com/jovie-extension-smoke';
const flagsUrl = 'https://jov.ie/api/extension/flags';
const executablePath = process.env.CHROME_EXECUTABLE_PATH;
const context = await chromium.launchPersistentContext('', {
  ...(executablePath ? { executablePath } : { channel: 'chrome' }),
  headless: true,
  args: ['--enable-unsafe-extension-debugging'],
  ignoreDefaultArgs: ['--disable-extensions'],
  timeout: 15_000,
});
context.setDefaultTimeout(5_000);

try {
  const browser = context.browser();
  assert(browser, 'Chrome browser connection unavailable');
  const cdp = await browser.newBrowserCDPSession();
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  context.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await context.route(/^https?:\/\//, async route => {
    const url = route.request().url();
    if (url === fixtureUrl) {
      return route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><title>Release fixture</title>
          <link rel="icon" href="data:,">
          <label>Project name <input type="text" placeholder="Project name"></label>`,
      });
    }
    if (url === flagsUrl) {
      return route.fulfill({
        json: {
          signedIn: false,
          subject: null,
          chatPromptEnabled: false,
          domains: [],
        },
      });
    }
    return route.abort();
  });

  const { id } = await cdp.send('Extensions.loadUnpacked', { path: dist });
  const origin = `chrome-extension://${id}`;
  const isWorker = worker => worker.url() === `${origin}/background.js`;
  const worker =
    context.serviceWorkers().find(isWorker) ??
    (await context.waitForEvent('serviceworker', isWorker));
  assert.equal(
    await worker.evaluate(() =>
      globalThis.chrome.action.onClicked.hasListeners()
    ),
    true,
    'Background worker must register its action listener'
  );

  const fixture = await context.newPage();
  await fixture.goto(fixtureUrl);
  await fixture.getByRole('textbox', { name: 'Project name' }).focus();

  const panel = await context.newPage();
  try {
    await panel.goto(`${origin}/sidepanel.html`);
    await panel.getByRole('button', { name: 'Sign In', exact: true }).waitFor();
    const preview = await panel.evaluate(async url => {
      const [tab] = await globalThis.chrome.tabs.query({ url });
      if (tab?.id === undefined) throw new Error('Missing fixture tab');
      return globalThis.chrome.tabs.sendMessage(tab.id, {
        type: 'jovie:get-insert-preview',
      });
    }, fixtureUrl);
    assert.deepEqual(preview, {
      ok: true,
      adapterId: 'awal-project',
      targetLabel: 'Project Name',
    });
  } finally {
    assert.deepEqual(errors, [], 'Chrome page and console errors');
  }

  console.log(
    `Chrome ${browser.version()} smoke passed: MV3 worker, signed-out panel, AWAL Project Name preview, 0 page/console errors`
  );
} finally {
  await context.close();
}
