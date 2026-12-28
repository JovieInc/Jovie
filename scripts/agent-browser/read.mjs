import { once } from 'node:events';
import { buffer, text } from 'node:stream/consumers';
import { blood, localPage, report } from './browser.mjs';

const [, , mode, input] = process.argv;
if (!['text', 'markdown', 'screenshot'].includes(mode)) {
  throw new Error(
    'Usage: agent:read text|markdown|screenshot http://localhost:PORT/path or - for HTML on stdin'
  );
}
const url = input === '-' ? null : localPage(input);
const html = url ? null : await text(process.stdin);

async function readChromium() {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      colorScheme: 'dark',
      serviceWorkers: 'block',
    });
    await page.route('**/*', route =>
      url && new URL(route.request().url()).origin === url.origin
        ? route.continue()
        : route.abort()
    );
    if (url) {
      const response = await page.goto(url.href, { timeout: 15000 });
      if (!response?.ok()) throw new Error(`HTTP ${response?.status()}`);
    } else await page.setContent(html, { timeout: 15000 });
    if (mode === 'screenshot') return await page.screenshot();
    return await page.evaluate(markdown => {
      if (markdown) {
        for (const el of document.querySelectorAll(
          'h1,h2,h3,h4,h5,h6,li,a[href]'
        )) {
          if (el instanceof HTMLAnchorElement) {
            el.innerText = `[${el.innerText}](${el.href})`;
          } else {
            el.prepend(
              el.tagName === 'LI'
                ? '- '
                : `${'#'.repeat(Number(el.tagName[1]))} `
            );
          }
        }
      }
      return document.body.innerText;
    }, mode === 'markdown');
  } finally {
    await browser.close();
  }
}

function checked(data) {
  if (
    mode === 'screenshot'
      ? data.length < 24 || data.toString('ascii', 1, 4) !== 'PNG'
      : !data.toString().trim()
  ) {
    throw new Error('empty-or-invalid');
  }
  return data;
}

let fallback;
let result;
try {
  result = checked(
    await blood(
      url,
      [
        mode,
        '--dark',
        '--timeout',
        '5000',
        ...(url ? [url.href] : ['--html', html]),
      ],
      async child => {
        const timer = setTimeout(() => child.kill('SIGKILL'), 7000);
        try {
          const [[code], data] = await Promise.all([
            once(child, 'exit'),
            buffer(child.stdout),
          ]);
          if (code !== 0)
            throw new Error(
              code === null || code === 5 ? 'timeout' : `exit-${code}`
            );
          return data;
        } finally {
          clearTimeout(timer);
        }
      }
    )
  );
} catch (error) {
  fallback = error.code ?? error.message;
  result = checked(await readChromium());
} finally {
  report({
    mode,
    fallback,
    switches: Number(Boolean(fallback)),
    ok: Boolean(result),
  });
}
process.stdout.write(result);
