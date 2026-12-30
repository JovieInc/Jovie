import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { syntheticBrowser } from '../../../scripts/lib/synthetic-browser.cjs';

// Use the same Lighthouse installation as LHCI, with no external navigation.
const require = createRequire(import.meta.url);
const lhci = createRequire(require.resolve('@lhci/cli/package.json'));
const { default: lighthouse } = await import(lhci.resolve('lighthouse'));
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const code = stripTypeScriptTypes(
  read('../lib/tracking/json-beacon.ts')
).replace('export ', '');
test('Playwright and Lighthouse mark beacon and keepalive visits', async () => {
  const received = [];
  const server = createServer((req, res) => {
    if (req.method === 'POST')
      received.push([req.url, req.headers['x-synthetic-monitoring']]);
    res.setHeader('content-type', 'text/html');
    res.end(`<h1>Fixture</h1><script>${code}
 postJsonBeacon('/api/audience/visit?beacon',{});
 navigator.sendBeacon=()=>false;
 postJsonBeacon('/api/audience/visit?fetch',{});
 </script>`);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const port = Number(process.env.CHROME_DEBUG_PORT ?? 9338);
  function verify(source) {
    for (const method of ['beacon', 'fetch']) {
      const values = received.filter(
        ([path]) => path === '/api/audience/visit?' + method
      );
      assert.ok(
        values.length && values.every(([, value]) => value === source),
        JSON.stringify({ source, method, received })
      );
      console.log(source, method, 'marked');
    }
    received.length = 0;
  }
  try {
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH,
      args: ['--remote-debugging-port=' + port],
    });
    try {
      const page = await browser.newPage(syntheticBrowser());
      await page.goto(url + '/pw', { waitUntil: 'networkidle' });
      await page.close();
      verify('playwright');
      const { extraHeaders } = JSON.parse(read('../.lighthouserc.json')).ci
        .collect.settings;
      await lighthouse(url + '/lh', {
        port,
        extraHeaders,
        onlyCategories: ['performance'],
        logLevel: 'error',
      });
      verify('lighthouse');
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
});
