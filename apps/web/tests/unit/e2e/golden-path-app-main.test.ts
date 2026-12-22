import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectAppMain } from '../../e2e/helpers/golden-path-app-main';
import { chromiumInstalled } from '../helpers/chromium-installed';

const LOADING = '<main>Loading table</main>';
const LOADED = '<main id="main-content">Releases</main>';

describe.skipIf(!chromiumInstalled())('expectAppMain', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  async function check(body: string, finishLoading = false) {
    const page = await browser.newPage();
    try {
      await page.setContent(body);
      const loaded = expectAppMain(page);
      if (finishLoading) {
        await page
          .locator('#shell')
          .evaluate(node => node.setAttribute('hidden', ''));
        await page
          .locator('#stream')
          .evaluate(node => node.removeAttribute('hidden'));
      }
      await loaded;
    } finally {
      await page.close();
    }
  }

  it('waits past the loading shells for the streamed page', async () => {
    await expect(
      check(
        `<div id="shell">${LOADING}</div>
        <div hidden>${LOADING}</div>
        <div id="stream" hidden>${LOADED}</div>`,
        true
      )
    ).resolves.toBeUndefined();
  });

  it('refuses a page that never loads or is painted twice', async () => {
    await Promise.all([
      expect(check(LOADING)).rejects.toThrow('toBeVisible'),
      expect(check(`<div hidden>${LOADED}</div>${LOADING}`)).rejects.toThrow(
        'toBeVisible'
      ),
      expect(check(`${LOADED}${LOADED}`)).rejects.toThrow('strict mode'),
    ]);
  }, 20_000);
});
