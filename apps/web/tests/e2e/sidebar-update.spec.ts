import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { SHELL_RAIL_MOTION_MS } from '../../components/shell/rail-motion';
import {
  configureShellNavigation,
  waitForShellLayout,
} from './utils/shell-navigation';

configureShellNavigation('no-preference');

// Bundle the real shell and styles with deterministic IPC and route data.
// No account, backend, or live update is needed for these geometry checks.

test.use({ viewport: { width: 1512, height: 949 } });
let html: string;
test.beforeAll(async () => {
  const fixture = resolve('tests/e2e/fixtures/sidebar-update');
  const bundle = await build({
    configFile: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    logLevel: 'error',
    resolve: {
      alias: [
        {
          find: /^(next\/navigation|.*\/(DashboardDataContext|ShellSidebarOverrideContext|SidebarInboxLink|DesktopTitlebarSlot|DesktopUpdateProvider|electron-bridge|env-client|useVersionMonitor))$/,
          replacement: resolve(fixture, 'ports.tsx'),
        },
        { find: '@', replacement: process.cwd() },
      ],
    },
    build: {
      minify: false,
      write: false,
      cssCodeSplit: false,
      lib: {
        entry: resolve(fixture, 'entry.tsx'),
        formats: ['iife'],
        name: 'Shell',
      },
    },
  });
  const result = Array.isArray(bundle) ? bundle[0] : bundle;
  if (!('output' in result)) throw new Error('Expected a single shell build');
  const files = result.output;
  html =
    '<!DOCTYPE html><body>' +
    files
      .map(f =>
        f.type === 'chunk'
          ? '<script>const process={env:{NODE_ENV:"production"}};' +
            f.code.replaceAll('</script', '<\\/script') +
            '</script>'
          : f.fileName.endsWith('.css')
            ? '<style>' + f.source + '</style>'
            : ''
      )
      .join('');
});
for (const mac of [true, false]) {
  test(`pending update with customer panel on ${mac ? 'Mac' : 'web'}`, async ({
    page,
  }, info) => {
    const errorsOnPage: string[] = [];
    page.on('pageerror', e => errorsOnPage.push(e.message));
    await page.route('http://localhost/shell', r =>
      r.fulfill({
        contentType: 'text/html',
        body: html.replace(
          '<body>',
          mac ? '<html data-desktop-runtime="electron"><body>' : '<body>'
        ),
      })
    );
    // Simulate a fresh window left in the old narrow mode. The persisted
    // value was a boolean, shared with the loading skeleton.
    await page
      .context()
      .addCookies([
        { name: 'sidebar:state', value: 'false', url: 'http://localhost' },
      ]);
    await page.goto('http://localhost/shell');
    const rail = page.locator('#shell-left-rail');
    await expect(rail).toHaveAttribute('data-state', 'closed');
    await expect.soft(rail).toHaveCSS('width', '0px');
    await expect.soft(rail).toHaveAttribute('inert', '');
    const toggle = page.locator('[data-rail-toggle="left"]');
    const pill = page.getByTestId('runtime-update-pill');
    for (const state of ['pinned', 'hidden', 'restored', 'reopened']) {
      if (state === 'restored') await page.reload();
      else await toggle.click();
      const pinned = state === 'pinned' || state === 'reopened';
      await expect(rail).toHaveAttribute(
        'data-state',
        pinned ? 'open' : 'closed'
      );
      await expect(
        page.getByRole('button', { name: 'Save changes' })
      ).toBeVisible();
      await expect(rail.locator('[data-rail-label]')).toHaveCount(4);
      const samples = await rail.evaluateHandle(root => ({
        root,
        start: performance.now(),
        faults: new Set<string>(),
        desktop: document.documentElement.dataset.desktopRuntime === 'electron',
      }));
      await page.waitForFunction(
        ({ samples: { root, start, faults, desktop }, duration }) => {
          const rect = (s: string) =>
            document.querySelector(s)!.getBoundingClientRect();
          const full = parseFloat(
            getComputedStyle(root).getPropertyValue('--app-shell-sidebar-width')
          );

          const box = root.getBoundingClientRect();
          const column = rect('[data-sidebar="sidebar"]');
          if (column.width !== full) faults.add('resized column');
          if (desktop) {
            const lights = rect('[data-window-buttons]');
            for (const s of [
              'main',
              '[data-rail-toggle="left"]',
              '[data-sidebar="sidebar"]',
              '[data-top-spacing-owner] strong',
            ]) {
              const r = rect(s);
              if (
                r.width &&
                r.left < lights.right &&
                r.top < lights.bottom &&
                r.bottom > lights.top
              )
                faults.add(s + ' under window controls');
            }
          }
          if (box.width)
            for (const label of root.querySelectorAll('[data-rail-label]')) {
              const r = label.getBoundingClientRect();
              if (
                label.scrollWidth > label.clientWidth ||
                r.right > column.right + 1 ||
                r.left < column.left - 1 ||
                !r.width
              )
                faults.add('clipped ' + label.textContent);
            }
          const update = document
            .querySelector('[data-testid="runtime-update-pill"]')
            ?.getBoundingClientRect();
          for (const button of document.querySelectorAll('aside button')) {
            const action = button.getBoundingClientRect();
            if (
              update &&
              update.left < action.right &&
              update.right > action.left &&
              update.top < action.bottom &&
              update.bottom > action.top
            )
              faults.add('update overlaps ' + button.textContent);
          }
          return performance.now() - start >= duration;
        },
        { samples, duration: SHELL_RAIL_MOTION_MS + 100 },
        { polling: 'raf' }
      );
      const errors = await samples.evaluate(({ faults }) => [...faults]);
      await samples.dispose();
      await info.attach(state, {
        body: await page.screenshot({ path: info.outputPath(state + '.png') }),
        contentType: 'image/png',
      });
      expect.soft(errors, state).toEqual([]);
      expect
        .soft(await rail.evaluate(el => el.getBoundingClientRect().width))
        .toBe(pinned ? 244 : 0);
      expect
        .soft(
          await page
            .getByTestId('app-shell-sidebar-mount')
            .evaluate(el => el.getBoundingClientRect().width)
        )
        .toBe(pinned ? 244 : 0);
      expect.soft(errorsOnPage).toEqual([]);
      expect.soft(await pill.count()).toBe(mac ? 0 : 1);
      if (!mac)
        await expect(
          page.getByRole('button', { name: 'Reload Jovie to update' })
        ).toBeVisible();
      if (mac) {
        expect
          .soft(
            await page
              .getByRole('button', { name: 'Restart to update' })
              .count()
          )
          .toBe(pinned ? 1 : 0);
        const indicator = toggle.locator('[data-update-available]');
        if (pinned) await expect.soft(indicator).toHaveCount(0);
        else await expect.soft(indicator).toBeVisible();
      }
    }
  });
}

for (const width of [1440, 1470]) {
  test(`rail travel and logo at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 920 });
    await page.route('http://localhost/shell*', r =>
      r.fulfill({ contentType: 'text/html', body: html })
    );
    await page.goto('http://localhost/shell');
    const toggle = page.locator('[data-rail-toggle="left"]');
    const rail = page.locator('#shell-left-rail');
    const logo = rail.locator('[data-sidebar-footer-logo]');
    await logo.hover();
    const before = await logo.boundingBox();
    expect(before).not.toBeNull();
    await page.mouse.down();
    await expect(logo).toHaveCSS('filter', /brightness/);
    expect.soft(await logo.boundingBox()).toEqual(before);
    await page.mouse.up();
    const capture = async (name: string) => {
      await info.attach(name, {
        body: await page.screenshot({ path: info.outputPath(name + '.png') }),
        contentType: 'image/png',
      });
    };
    await capture('start');
    for (const direction of ['close', 'open', 'reverse']) {
      const frames = await toggle.evaluate(async button => {
        const column = document.querySelector('[data-sidebar="sidebar"]')!;
        const main = document.querySelector('main')!;
        const sample = () => [
          column.getBoundingClientRect().right,
          main.getBoundingClientRect().left,
        ];
        const start = sample();
        // Sample when React commits the new target, independent of frame rate.
        const root = document.getElementById('shell-left-rail')!;
        await new Promise<void>(resolve => {
          const observer = new MutationObserver(() => {
            observer.disconnect();
            resolve();
          });
          observer.observe(root, { attributeFilter: ['data-state'] });
          (button as HTMLElement).click();
        });
        const motions = document
          .getAnimations()
          .filter(
            a =>
              a instanceof CSSTransition &&
              ['width', 'transform', 'opacity', 'margin-left'].includes(
                a.transitionProperty
              )
          );
        for (const a of motions) {
          a.pause();
          a.currentTime = Number(a.effect!.getTiming().duration) / 2;
        }
        return { start, middle: sample() };
      });
      expect(frames.middle[1] - frames.middle[0]).toBeCloseTo(
        frames.start[1] - frames.start[0],
        1
      );
      await capture(direction + '-middle');
      if (direction === 'reverse')
        await toggle.evaluate(button => (button as HTMLElement).click());
      await page.evaluate(() => {
        for (const a of document.getAnimations())
          if (a.playState === 'paused') a.play();
      });
      await expect(rail).toHaveAttribute(
        'data-rail-phase',
        direction === 'close' ? 'closed' : 'open'
      );
      const end = await page.evaluate(() => [
        document
          .querySelector('[data-sidebar="sidebar"]')!
          .getBoundingClientRect().right,
        document.querySelector('main')!.getBoundingClientRect().left,
      ]);
      for (const [i, mid] of frames.middle.entries()) {
        const start = frames.start[i];
        if (direction === 'reverse') {
          expect(mid).toBeLessThan(start);
          expect(end[i]).toBeCloseTo(start);
        } else {
          expect(mid).toBeGreaterThan(Math.min(start, end[i]));
          expect(mid).toBeLessThan(Math.max(start, end[i]));
        }
      }
      await capture(direction + '-end');
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await logo.focus();
    await page.keyboard.press('Control+b');
    await expect(toggle).toBeFocused();
    await expect(rail).toHaveAttribute('inert', '');
    expect(
      await rail.evaluate(el =>
        el
          .getAnimations({ subtree: true })
          .filter(
            a =>
              a instanceof CSSTransition &&
              ['width', 'transform'].includes(a.transitionProperty)
          )
      )
    ).toHaveLength(0);
    await page.goto('http://localhost/shell?closed');
    await expect(rail).toHaveAttribute('data-rail-phase', 'closed');
    await capture('both-closed');
    await toggle.click();
    await expect(rail).toHaveAttribute('data-rail-phase', 'open');
    await capture('inspector-closed');
  });
}

test('peek floats above the route without allocating space', async ({
  page,
}) => {
  await page.route('http://localhost/shell*', r =>
    r.fulfill({ contentType: 'text/html', body: html })
  );
  await page
    .context()
    .addCookies([
      { name: 'sidebar:state', value: 'false', url: 'http://localhost' },
    ]);
  await page.goto('http://localhost/shell?peek');
  const rail = page.locator('#shell-left-rail');
  const main = page.locator('main');
  await expect(rail).toHaveAttribute('data-rail-phase', 'closed');
  await waitForShellLayout(page);
  const before = await main.boundingBox();
  await page.locator('[data-rail-toggle="left"]').hover();
  await expect(rail).toHaveAttribute('data-rail-phase', 'open');
  await expect(rail.locator('[data-sidebar-footer-logo]')).toBeInViewport();
  expect(await main.boundingBox()).toEqual(before);
  await page.mouse.move(600, 400);
  await expect(rail).toHaveAttribute('data-rail-phase', 'closed');
});
