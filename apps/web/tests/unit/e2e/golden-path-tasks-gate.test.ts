// @vitest-environment node
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectFreeTasksGate } from '../../e2e/helpers/golden-path-tasks-gate';
import { chromiumInstalled } from '../helpers/chromium-installed';

const ORIGIN = 'https://app.test';
const LOCK =
  '<section data-testid="tasks-upgrade-interstitial">Upgrade</section>';
const WORKSPACE =
  '<section data-testid="tasks-workspace"><button>New Task</button></section>';

describe.skipIf(!chromiumInstalled())('expectFreeTasksGate', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch();
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  async function gate(body: string) {
    const page = await browser.newPage();
    try {
      await page.route(`${ORIGIN}/**`, route =>
        route.fulfill({ contentType: 'text/html', body })
      );
      await expectFreeTasksGate(page, ORIGIN);
    } finally {
      await page.close();
    }
  }

  it('accepts the live lock while the shell retains a hidden copy', async () => {
    await expect(
      gate(`<div hidden>${LOCK}</div><main>${LOCK}</main>`)
    ).resolves.toBeUndefined();
  });

  it('refuses an unlocked, hidden or doubly painted lock', async () => {
    await Promise.all([
      expect(gate(`<main>${WORKSPACE}</main>`)).rejects.toThrow(
        'visible/total: upgrade=0/0, workspace=1/1, loading=0/0, load error=0/0'
      ),
      expect(gate(`<main>${LOCK}${WORKSPACE}</main>`)).rejects.toThrow(
        'New Task'
      ),
      expect(gate(`<div hidden>${LOCK}</div>`)).rejects.toThrow(
        'visible/total: upgrade=0/1'
      ),
      expect(gate(`<main>${LOCK}${LOCK}</main>`)).rejects.toThrow(
        'visible/total: upgrade=2/2'
      ),
    ]);
  }, 20_000);
});
