import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const recoveryScript = readFileSync(
  path.join(__dirname, '../../public/stale-script-recovery.js'),
  'utf8'
);

function pageHtml(options: {
  readonly recovery: boolean;
  readonly body?: string;
}): string {
  const script = options.recovery
    ? '<script src="/stale-script-recovery.js"></script>'
    : '';
  return `<!doctype html><html><head>${script}</head><body>${options.body ?? '<p>home</p>'}</body></html>`;
}

async function listen(
  recovery: boolean,
  body?: string
): Promise<{ server: Server; origin: string }> {
  const server = createServer((request, response) => {
    if (request.url === '/api/health/build-info') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ buildId: 'build-live' }));
      return;
    }
    if (request.url === '/stale-script-recovery.js') {
      response.writeHead(200, { 'content-type': 'text/javascript' });
      response.end(recoveryScript);
      return;
    }
    if (request.url === '/missing-chunk.js') {
      response.writeHead(404, { 'content-type': 'text/javascript' });
      response.end('missing');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(pageHtml({ recovery, body }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('recovery server did not bind');
  }
  return { server, origin: `http://127.0.0.1:${address.port}` };
}

async function dispatchChunkError(page: Page) {
  await page.evaluate(() => {
    window.dispatchEvent(
      new ErrorEvent('error', {
        error: new Error('Failed to load chunk /_next/static/chunks/old.js'),
      })
    );
  });
}

test.describe('stale script recovery', () => {
  test('reloads an old tab once after a missing chunk, then stops', async ({
    page,
  }) => {
    const { server, origin } = await listen(true);
    try {
      let loads = 0;
      page.on('load', () => {
        loads += 1;
      });
      await page.goto(origin);
      await dispatchChunkError(page);
      await expect.poll(() => loads).toBe(2);
      const secondAttempt = page.waitForResponse(response =>
        response.url().includes('/api/health/build-info')
      );
      await dispatchChunkError(page);
      await secondAttempt;
      expect(loads).toBe(2);
      expect(
        await page.evaluate(() =>
          sessionStorage.getItem('jovie:stale-script-reload:build-live')
        )
      ).toBe('1');
    } finally {
      server.close();
    }
  });

  test('does not reload on current main behavior when recovery is absent', async ({
    page,
  }) => {
    const { server, origin } = await listen(false);
    try {
      let loads = 0;
      page.on('load', () => {
        loads += 1;
      });
      await page.goto(origin);
      await dispatchChunkError(page);
      await dispatchChunkError(page);
      await expect(page.locator('body')).toBeVisible();
      expect(loads).toBe(1);
    } finally {
      server.close();
    }
  });

  test('reloads once for a transient missing script and not for an ordinary error', async ({
    page,
  }) => {
    const { server, origin } = await listen(
      true,
      '<p>home</p><script src="/missing-chunk.js"></script>'
    );
    try {
      let loads = 0;
      page.on('load', () => {
        loads += 1;
      });
      await page.goto(origin);
      await expect.poll(() => loads).toBe(2);
    } finally {
      server.close();
    }

    const ordinary = await listen(true);
    try {
      let loads = 0;
      page.on('load', () => {
        loads += 1;
      });
      await page.goto(ordinary.origin);
      await page.evaluate(() => {
        window.dispatchEvent(
          new ErrorEvent('error', { error: new Error('render failed') })
        );
      });
      await expect(page.locator('body')).toBeVisible();
      expect(loads).toBe(1);
    } finally {
      ordinary.server.close();
    }
  });

  test('does not reload when storage is blocked or input is unsaved', async ({
    page,
  }) => {
    const blocked = await listen(true);
    try {
      await page.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new Error('blocked');
        };
      });
      let loads = 0;
      page.on('load', () => {
        loads += 1;
      });
      await page.goto(blocked.origin);
      const blockedAttempt = page.waitForResponse(response =>
        response.url().includes('/api/health/build-info')
      );
      await dispatchChunkError(page);
      await blockedAttempt;
      expect(loads).toBe(1);
    } finally {
      blocked.server.close();
    }

    const unsaved = await listen(true, '<textarea>draft</textarea>');
    try {
      let loads = 0;
      page.on('load', () => {
        loads += 1;
      });
      await page.goto(unsaved.origin);
      await page.locator('textarea').fill('draft changed');
      await dispatchChunkError(page);
      await expect(page.locator('textarea')).toHaveValue('draft changed');
      expect(loads).toBe(1);
    } finally {
      unsaved.server.close();
    }
  });

  test('lets a second tab reload on its own first failure', async ({
    browser,
  }) => {
    const { server, origin } = await listen(true);
    const first = await browser.newPage();
    const second = await browser.newPage();
    try {
      let firstLoads = 0;
      let secondLoads = 0;
      first.on('load', () => {
        firstLoads += 1;
      });
      second.on('load', () => {
        secondLoads += 1;
      });
      await first.goto(origin);
      await second.goto(origin);
      await dispatchChunkError(first);
      await expect.poll(() => firstLoads).toBe(2);
      expect(secondLoads).toBe(1);
      await dispatchChunkError(second);
      await expect.poll(() => secondLoads).toBe(2);
    } finally {
      await first.close();
      await second.close();
      server.close();
    }
  });
});
