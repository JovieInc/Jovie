import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { isCodeFlagEnabled } from '../../apps/web/lib/flags/code-flags.ts';
import {
  measureLineLimits,
  overLimit,
} from '../../apps/web/tests/e2e/utils/heading-line-limits.ts';
import {
  ACTION_BUTTON_VISIBLE_HEIGHT_PX,
  HEADER_BUTTON_VISIBLE_HEIGHT_PX,
} from '../../packages/ui/atoms/button-contract.ts';
import { measurePage, observeShifts } from './look-measure.mjs';

// Linux WebKit adds significant-bit and colour-space hints. The reviewed
// transport accepts only IHDR, IDAT and IEND. Preserve every pixel byte and
// leave all other validation (including unknown chunks) to the upload guard.
export function screenshotPng(bytes) {
  const parts = [bytes.subarray(0, 8)];
  for (let i = 8; i < bytes.length; ) {
    const end = i + 12 + bytes.readUInt32BE(i);
    const kind = bytes.toString('ascii', i + 4, i + 8);
    if (kind === 'sBIT' || kind === 'sRGB') {
      if (crc32(bytes.subarray(i + 4, end - 4)) !== bytes.readUInt32BE(end - 4))
        throw Error('Invalid PNG metadata');
    } else parts.push(bytes.subarray(i, end));
    i = end;
  }
  return Buffer.concat(parts);
}

export const blocked = response =>
  response.status() === 403 ||
  response.headers()['x-vercel-mitigated'] === 'challenge';
export const firstParty = (url, origin) =>
  [origin, 'https://jov.ie', 'https://www.jov.ie'].includes(
    new URL(url).origin
  );

export async function visit(
  page,
  {
    origin,
    path,
    expected = path,
    prefix,
    out,
    open = !isCodeFlagEnabled('PUBLIC_SIGNUP_CLOSED'),
  }
) {
  const faults = [];
  let firewall = false;
  const failure = (rule, element) => faults.push({ rule, element, y: 0 });
  page.on('pageerror', e => failure('page-error', 'window.' + e.name));
  page.on('response', res => {
    if (!firstParty(res.url(), origin)) return;
    if (blocked(res)) firewall = true;
    else if (res.status() >= 400)
      failure(
        'request-' + res.status(),
        res.request().resourceType() + ' ' + new URL(res.url()).pathname
      );
  });
  page.on('requestfailed', req => {
    if (
      firstParty(req.url(), origin) &&
      !/aborted|cancelled|canceled/i.test(req.failure()?.errorText)
    )
      failure(
        'request-failed',
        req.resourceType() + ' ' + new URL(req.url()).pathname
      );
  });
  await page.addInitScript(observeShifts);
  const response = await page.goto(origin + path, {
    waitUntil: 'domcontentloaded',
    timeout: 30000,
  });
  const check = async () => {
    const url = new URL(page.url());
    if (
      firewall ||
      /Vercel Security Checkpoint|Security Verification/i.test(
        await page.title()
      )
    )
      throw Error('firewall');
    if (url.origin !== origin || ![path, expected].includes(url.pathname))
      throw Error('unexpected redirect');
  };
  await check();
  if (!response?.ok()) throw Error('HTTP ' + response?.status());
  await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const height = page.viewportSize().height;
  const scroll = async y => {
    await page.evaluate(
      top => window.scrollTo({ top, behavior: 'instant' }),
      y
    );
    await page.waitForTimeout(120);
    return page.evaluate(() => ({
      y: scrollY,
      bottom:
        scrollY + innerHeight >= document.documentElement.scrollHeight - 1,
    }));
  };
  for (let i = 0; i < 100; i++) {
    if ((await scroll(i * (height - 64))).bottom) break;
  }
  await scroll(0);
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        [...document.images].map(img => img.decode().catch(() => {}))
      ),
      new Promise(resolve => setTimeout(resolve, 2500)),
    ])
  );
  await check();
  const over = overLimit(await measureLineLimits(page, 'body'));
  const data = await page.evaluate(measurePage, {
    over,
    open,
    buttonHeight: ACTION_BUTTON_VISIBLE_HEIGHT_PX,
    headerHeight: HEADER_BUTTON_VISIBLE_HEIGHT_PX,
  });
  const shots = [];
  for (let i = 0; i < 14; i++) {
    const { y, bottom } = await scroll(i * (height - 64));
    await check();
    const file = prefix + '-' + i + '.png';
    const bytes = await page.screenshot({
      animations: 'disabled',
      timeout: 8000,
    });
    await check();
    await writeFile(join(out, file), screenshotPng(bytes));
    shots.push({ file, y });
    if (bottom) break;
  }
  return { faults: [...data.faults, ...faults], links: data.links, shots };
}

export function withinCap(index, row) {
  if (index < 260) return true;
  row.problem = 'page cap';
  return false;
}

export async function checkLinks(rows, origin, direct) {
  const links = new Map();
  for (const row of rows) {
    for (const link of row.links || []) {
      const url = new URL(link.url);
      if (!firstParty(url, origin)) continue;
      const path = url.pathname + url.search;
      if (!links.has(path)) links.set(path, []);
      links.get(path).push({ row, link });
    }
  }
  const pending = links.entries();
  async function worker() {
    for (const [path, refs] of pending) {
      try {
        let r = await direct(origin + path, {
          method: 'HEAD',
          signal: AbortSignal.timeout(8000),
        });
        if (r.status === 405)
          r = await direct(origin + path, {
            signal: AbortSignal.timeout(8000),
          });
        if (
          r.status === 403 ||
          r.headers.get('x-vercel-mitigated') === 'challenge'
        )
          throw Error('firewall');
        if (r.status === 404 || r.status >= 500)
          for (const { row, link } of refs)
            row.faults.push({
              ...link,
              rule: 'link-' + r.status,
              element: link.element + ' ' + new URL(link.url).pathname,
            });
      } catch {
        for (const { row } of refs)
          row.problem = 'link not looked at ' + new URL(origin + path).pathname;
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}
