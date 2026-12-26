import { execFileSync, fork } from 'node:child_process';
import { chromium, type Locator, type Page } from '@playwright/test';
import { artist, handle, services } from '../tests/e2e/signup/stubs';
import { medianNumber } from './performance-resource-stats';
import { SIGNUP_SCREENS } from './performance-route-manifest';

type Screen = keyof typeof SIGNUP_SCREENS;
type Paint = { time: number; type: string; size: number; name: string };
interface Lab {
  paints: Paint[];
  layouts: { time: number; value: number }[];
  from?: number;
  ready?: number;
}
declare global {
  interface Window {
    signupLab: Lab;
  }
}

// Chromium stops document LCP at the first input. For screens within a
// document, use Element Timing on the newly painted copy instead.
export function observe() {
  const lab: Lab = (window.signupLab = { paints: [], layouts: [] });
  for (const type of [
    'paint',
    'largest-contentful-paint',
    'layout-shift',
    'element',
  ]) {
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const e = entry as PerformanceEntry & {
          hadRecentInput?: boolean;
          value: number;
          size: number;
          intersectionRect?: DOMRectReadOnly;
        };
        if (type === 'layout-shift') {
          if (!e.hadRecentInput)
            lab.layouts.push({ time: e.startTime, value: e.value });
          continue;
        }
        const rect = e.intersectionRect;
        lab.paints.push({
          type,
          time: e.startTime,
          size: rect ? rect.width * rect.height : e.size,
          name: e.name,
        });
      }
    }).observe({ type, buffered: true });
  }
  new MutationObserver(records => {
    for (const record of records) {
      for (const root of record.addedNodes) {
        if (!(root instanceof Element)) continue;
        for (const node of [root, ...root.querySelectorAll('*')]) {
          if (
            /^(H[1-6]|BUTTON|LABEL|P|SPAN|INPUT|DIV|A)$/.test(node.tagName) &&
            (node.tagName !== 'DIV' || node.firstChild?.nodeType === 3)
          ) {
            node.setAttribute('elementtiming', 'signup');
          }
        }
      }
    }
  }).observe(document, { subtree: true, childList: true });
}

export function read() {
  const { from = 0, ready, paints, layouts } = window.signupLab;
  const soft = from !== 0;
  const elements = paints.filter(
    e => e.type === 'element' && e.time >= from && e.size > 0
  );
  const first = soft
    ? elements[0]
    : paints.find(e => e.name === 'first-contentful-paint');
  const largest = soft
    ? elements.sort((a, b) => b.size - a.size)[0]
    : paints.filter(e => e.type === 'largest-contentful-paint').at(-1);
  const nav = performance.getEntriesByType(
    'navigation'
  )[0] as PerformanceNavigationTiming;
  if (!first || !largest || !ready || !nav)
    throw Error('Missing screen measurement');
  return [
    first.time - from,
    largest.time - from,
    layouts.filter(e => e.time >= from).reduce((a, b) => a + b.value, 0),
    soft ? ready - from : nav.responseStart,
  ];
}

export async function walk(page: Page) {
  const rows = new Map<Screen, number[]>();
  page.setDefaultTimeout(3000);
  const { errors } = await services(page);
  await page.addInitScript(observe);
  async function measure(id: Screen, ready: Locator, action: string | Locator) {
    if (typeof action === 'string') await page.goto(action);
    else {
      // Start at browser input, excluding Playwright locator/actionability waits.
      await page.evaluate(() => {
        document.addEventListener(
          'click',
          event => {
            window.signupLab.from = event.timeStamp;
          },
          { capture: true, once: true }
        );
      });
      await action.click();
    }
    await ready.waitFor({ state: 'visible' });
    await page.evaluate(() => {
      window.signupLab.ready = performance.now();
    });
    // Collect paints through the end of the entrance transition.
    await page.evaluate(
      () => new Promise<void>(resolve => setTimeout(resolve, 350))
    );
    try {
      rows.set(id, await page.evaluate(read));
    } catch (error) {
      throw Error(id + ' ' + String(error) + ' ' + errors.join(', '));
    }
  }
  const who = page.getByRole('combobox', { name: 'Who are you?' });
  await measure('who', who, '/start');
  await who.fill(artist.name);
  const option = page.getByRole('option', { name: /Lumen Vale/ });
  await option.waitFor();
  const me = page.getByRole('button', { name: 'That’s Me' });
  await measure('artist', me, option);
  const address = page.getByTestId('onboarding-address-step').locator('input');
  await measure('address', address, me);
  await address.fill(handle);
  const confirm = page.getByTestId('onboarding-confirm-handle');
  await confirm.waitFor();
  await measure(
    'save',
    page.getByRole('heading', { name: new RegExp(handle) }),
    confirm
  );
  const email = page.locator('#auth-email');
  await email.waitFor();
  // The current form renders email in Save your page, in the same paint.
  rows.set('email', await page.evaluate(read));
  await email.fill('lumen@example.test');
  await measure(
    'code',
    page.locator('input[autocomplete=one-time-code]').first(),
    page.getByRole('button', { name: 'Send sign-in code' })
  );
  await measure(
    'live',
    page.getByTestId('onboarding-live-done'),
    '/start?resume=profile-ready'
  );
  await measure(
    'held',
    page.getByText(/reserved|address is saved/i).first(),
    '/waitlist'
  );
  await measure(
    'checkout',
    page.getByTestId('onboarding-checkout-start'),
    '/onboarding/checkout'
  );
  await measure(
    'paid',
    page.getByTestId('checkout-success-paid'),
    '/billing/success?session_id=cs_test_signup'
  );
  if (errors.length) throw Error(errors.join(', '));
  return rows;
}

// The committed ceiling is the median of three seven-run batch medians
// plus their maximum absolute deviation from that median and 2% (at
// least 1 ms or 0.0001 CLS), rounded up. Never rewrite it from one run.
function summarize(values: number[]) {
  if (values.length !== 21 || values.some(n => !Number.isFinite(n) || n < 0))
    throw Error('Incomplete lab samples');
  const batches = [0, 7, 14].map(start =>
    medianNumber(values.slice(start, start + 7))
  );
  return { median: medianNumber(batches), batches, values };
}

function compareBase(base: string) {
  if (!/^[0-9a-f]{40}$/.test(base)) throw Error('Expected a comparison SHA');
  const file = 'apps/web/scripts/performance-signup.json';
  const git = (...args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  if (!git('ls-tree', '--full-tree', base, '--', file)) return;
  const old = JSON.parse(git('show', base + ':' + file)) as Record<
    string,
    number[]
  >;
  checkLimits(old);
}

export function checkLimits(old: Record<string, number[]>) {
  for (const [name, limits] of Object.entries(old)) {
    const current: number[] | undefined = SIGNUP_SCREENS[name as Screen];
    if (!current || limits.some((n, i) => !(current[i] <= n)))
      throw Error('Removed or raised signup limit: ' + name);
  }
}

export async function checkSignup(base: string) {
  compareBase(base);
  const server = fork('tests/e2e/signup/build.mjs', [], { execArgv: [] });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.once('exit', () => reject(Error('Signup server failed')));
      server.once('message', message =>
        message === 'ready'
          ? resolve()
          : reject(Error('Unexpected server response'))
      );
    });
    const browser = await chromium.launch();
    try {
      const samples: Map<Screen, number[]>[] = [];
      for (let i = 0; i < 21; i++) {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          baseURL: 'http://127.0.0.1:4178',
          serviceWorkers: 'block',
        });
        try {
          samples.push(await walk(page));
        } finally {
          await page.close();
        }
      }
      checkSamples(samples);
    } finally {
      await browser.close();
    }
  } finally {
    server.kill();
  }
}

export function checkSamples(
  samples: ReadonlyMap<Screen, readonly number[]>[]
) {
  const failures = [];
  for (const id of Object.keys(SIGNUP_SCREENS) as Screen[]) {
    const limits: number[] = SIGNUP_SCREENS[id];
    const metrics = [0, 1, 2, 3].map(i =>
      summarize(samples.map(run => run.get(id)?.[i] ?? Number.NaN))
    );
    console.log(JSON.stringify({ id, metrics }));
    if (
      limits.length !== 4 ||
      metrics.some(
        ({ median }, i) => !Number.isFinite(limits[i]) || median > limits[i]
      )
    )
      failures.push(id);
  }
  if (failures.length)
    throw Error('Signup budget failures: ' + failures.join(', '));
}
