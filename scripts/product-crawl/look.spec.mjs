import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium, webkit } from 'playwright';
import { validPlaywrightPng } from '../lib/playwright-png.mjs';
import { difference, findings } from './look-report.mjs';

import { checkLinks, visit } from './look-visit.mjs';

const button = '<button>Go</button>';
const twins = [
  ['h1-lines', '<h1>A<br>B<br>C</h1>', '<h1>A<br>B</h1>'],
  ['h2-lines', '<h2>A<br>B<br>C</h2>', '<h2>A<br>B</h2>'],
  ['h3-lines', '<h3>A<br>B<br>C<br>D</h3>', '<h3>A<br>B<br>C</h3>'],
  [
    'eyebrow-lines',
    '<div data-eyebrow>A<br>B</div>',
    '<div data-eyebrow>A</div>',
  ],
  ['h1-count', '<h1>Duplicate</h1>', ''],
  [
    'heading-hidden',
    '<h2>Title <span hidden>missing</span></h2>',
    '<h2>Title missing</h2>',
  ],
  [
    'heading-clipped',
    '<h2 style="height:4px;overflow:hidden">Title</h2>',
    '<h2>Title</h2>',
  ],
  [
    'edge',
    '<div style="position:absolute;left:-10px">Bad</div>',
    '<div>Good</div>',
  ],
  ['sideways-scroll', '<div style="width:600px">Wide</div>', '<div>Fits</div>'],
  [
    'text-clipped',
    '<div class="cut">Missing words</div>',
    '<div class="cut" style="text-overflow:ellipsis">Shortened</div>',
  ],
  [
    'overlap',
    '<div style="position:absolute">Word</div><div>Word</div>',
    '<div>Word</div><div>Word</div>',
  ],
  [
    'overlap',
    '<button style="position:absolute">A</button>' + button,
    button + button,
  ],
  [
    'layout-shift',
    '<div id="move">Moving<br>text<br>here</div><script>setTimeout(()=>document.getElementById("move").style.marginTop="210px",100)</script>',
    '<div>Still</div>',
  ],
  [
    'page-error',
    '<script>throw Error("broken")</script>',
    '<script>void 0</script>',
  ],
  [
    'request-500',
    '<script>fetch("/500")</script>',
    '<script>fetch("/ok")</script>',
  ],
  [
    'image',
    '<img width="50" height="50" alt="bad" src="/404">',
    '<img width="50" height="50" alt="ok" src="/image">',
  ],
  ['link-404', '<a href="/404">Gone</a>', '<a href="/ok">Here</a>'],
  ['link-500', '<a href="/500">Down</a>', '<a href="/ok">Here</a>'],
  ['staging-host', 'staging.jov.ie', 'jov.ie'],
  ['closed-copy', 'Request access', 'Join'],
  ['closed-copy', 'Private launch access', 'Join'],
  ['empty-main', '<main>Nothing here</main>', '<main>Welcome</main>'],
  [
    'empty-frame',
    '<figure style="height:300px"><span>Top</span></figure>',
    '<figure><span>Full</span></figure>',
  ],
  ['button', '<button style="height:53px">Go</button>', button],
  ['button', '<button style="border-radius:2px">Go</button>', button],
  [
    'header-buttons',
    '<header>' + button + '<button style="padding:0 18px">B</button></header>',
    '<header>' + button + button + '</header>',
  ],
  [
    'header-buttons',
    '<header>' + button + '<button style="height:28px">B</button></header>',
    '<header>' + button + button + '</header>',
  ],
];

test('local signed-out pages', async t => {
  let html = '';
  const server = createServer((req, res) => {
    if (req.url === '/challenge')
      res.setHeader('x-vercel-mitigated', 'challenge');
    if (/^\/\d+$/.test(req.url)) res.statusCode = Number(req.url.slice(1));
    if (req.url === '/image') {
      res.setHeader('content-type', 'image/svg+xml');
      res.end(
        '<svg width="50" height="50" xmlns="http://www.w3.org/2000/svg"/>'
      );
    } else {
      res.setHeader('content-type', 'text/html');
      res.end(req.url === '/' ? html : 'fixture');
    }
  });
  await new Promise(resolve =>
    server.listen(0, '127.0.0.1', () => resolve(undefined))
  );
  t.after(() => server.close());
  const origin =
    'http://127.0.0.1:' +
    /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const out = await mkdtemp(join(tmpdir(), 'look-'));
  let i = 0;
  async function read(content, path = '/', open = true) {
    html =
      '<style>button{height:32px;border-radius:99px;padding:0 10px}.cut{white-space:nowrap;width:28px;overflow:hidden}</style>' +
      (content.startsWith('<h1>A') ? '' : '<h1>Welcome</h1>') +
      content;
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const row = {
      key: path + ' chromium 390',
      out,
      origin,
      path,
      prefix: String(i++),
      open,
    };
    try {
      Object.assign(row, await visit(page, row), { done: true });
      await checkLinks([row], origin, fetch);
      return row;
    } finally {
      await page.close();
    }
  }
  for (const [rule, bad, good] of twins) {
    await t.test(rule + ' ' + i, async () => {
      const broken = await read(bad);
      const clean = await read(good);
      assert.ok(
        broken.faults.some(f => f.rule === rule),
        JSON.stringify(broken.faults)
      );
      assert.deepEqual(clean.faults, []);
      assert.ok(
        [...findings([broken]).values()].every(name => name.endsWith('.png'))
      );
    });
  }
  await t.test('firewall and challenge are never clean', async () => {
    for (const path of ['/403', '/challenge'])
      await assert.rejects(read('', path), /firewall/);
  });
  await t.test('signup closed and viewport comparison', async () => {
    const a = await read('Request access', '/', false);
    assert.deepEqual(a.faults, []);
    const b = await read('Other');
    const file = join(out, a.shots[0].file);
    assert.equal(await difference(file, file), 0);
    assert.ok((await difference(file, join(out, b.shots[0].file))) > 0);
  });
});

test('WebKit estimates load shifts and photographs overlapping phone screens', async t => {
  const browser = await webkit.launch();
  t.after(() => browser.close());
  const out = await mkdtemp(join(tmpdir(), 'look-phone-'));
  for (const shift of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const origin = 'http://localhost';
    const html =
      '<style>body{margin:0}h1{height:220px;margin:0}</style><h1>Title</h1><section style="height:12000px">Long page</section>' +
      (shift
        ? '<script>setTimeout(()=>document.body.style.paddingTop="150px",120)</script>'
        : '');
    await page.route(origin + '/', route =>
      route.fulfill({ contentType: 'text/html', body: html })
    );
    const row = await visit(page, {
      origin,
      path: '/',
      out,
      prefix: String(shift),
    });
    assert.equal(
      row.faults.some(f => f.rule === 'layout-shift'),
      shift
    );
    assert.equal(row.shots.length, 14);
    assert.ok(validPlaywrightPng(await readFile(join(out, row.shots[0].file))));
    assert.equal(row.shots[1].y - row.shots[0].y, 844 - 64);
    await page.close();
  }
});
