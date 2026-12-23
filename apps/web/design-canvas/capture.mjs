#!/usr/bin/env node
/**
 * Photographs every canvas screen from the static canvas build and runs the
 * design rules on it. Pictures and report.json go to --out.
 *
 *   node design-canvas/capture.mjs --site <storybook-out> --out <dir>
 */
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { checkScreen } from './rules.mjs';

const arg = name => process.argv[process.argv.indexOf(`--${name}`) + 1];
const site = path.resolve(arg('site'));
const out = path.resolve(arg('out'));
const { sizes, screens } = JSON.parse(
  readFileSync(new URL('./screens.json', import.meta.url), 'utf8')
);
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

mkdirSync(out, { recursive: true });
const server = createServer((req, res) => {
  const file = path.join(
    site,
    path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  );
  if (!file.startsWith(site) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
  });
  createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
// Each line reads "group: name: sizes: story".
const jobs = Object.entries(screens).flatMap(([id, line]) => {
  const [group, name, on, story] = line.split(': ');
  return on.split(' ').map(size => ({ id, group, name, story, size }));
});
const report = [];
async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const [width, height] = sizes[job.size];
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: job.size === 'phone' ? 2 : 1,
      colorScheme: 'dark',
    });
    const page = await context.newPage();
    const errors = [];
    const missing = [];
    page.on('pageerror', error => errors.push(String(error).slice(0, 300)));
    page.on('response', response => {
      if (response.status() === 404)
        missing.push(new URL(response.url()).pathname);
    });
    const row = {
      id: job.id,
      name: job.name,
      group: job.group,
      size: job.size,
      story: job.story,
    };
    try {
      await page.goto(`${base}/iframe.html?viewMode=story&id=${job.story}`, {
        waitUntil: 'load',
      });
      await page
        .locator('body.sb-show-main, body.sb-show-errordisplay')
        .first()
        .waitFor({ timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(900);
      row.failed = await page.evaluate(() =>
        document.body.classList.contains('sb-show-errordisplay')
      );
      row.file = `${job.id}-${job.size}.png`;
      await page.screenshot({ path: path.join(out, row.file) });
      row.findings = row.failed
        ? []
        : await page.evaluate(checkScreen, {
            marketing: job.group === 'Marketing',
            phone: job.size === 'phone',
          });
    } catch (error) {
      row.failed = true;
      row.reason = String(error).slice(0, 300);
    }
    report.push({
      ...row,
      errors: errors.slice(0, 3),
      missing: [...new Set(missing)].slice(0, 8),
    });
    await context.close();
  }
}
await Promise.all(Array.from({ length: 4 }, work));
await browser.close();
server.close();
report.sort((a, b) => a.id.localeCompare(b.id) || a.size.localeCompare(b.size));
writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
const passed = report.filter(row => !row.failed && !row.findings.length).length;
console.log(
  `${report.length} pictures, ${passed} pass every rule, ${report.filter(row => row.failed).length} did not open`
);
for (const row of report) {
  console.log(
    `${row.failed ? 'X' : row.findings.length ? '-' : 'ok'} ${row.id} ${row.size}: ${row.failed ? (row.reason ?? 'story error') : row.findings.map(f => `${f.rule} ${f.count}`).join(', ')}`
  );
}
