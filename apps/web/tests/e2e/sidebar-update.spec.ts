import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { SHELL_RAIL_MOTION_MS } from '../../components/shell/rail-motion';
import { configureShellNavigation } from './utils/shell-navigation';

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
          if (box.width !== full && box.width !== 0)
            faults.add('intermediate rail width');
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
                r.right > box.right ||
                r.left < box.left ||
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
