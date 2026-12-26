import { expect, test } from '@playwright/test';
import './content-geometry-matrix';
import {
  desktopUpdateInstalls,
  desktopUpdateListener,
  fireDesktopUpdate,
  installDesktopUpdateFixture,
} from './utils/desktop-update-fixture';
import { configureShellNavigation } from './utils/shell-navigation';
import { type Standing, surfaceStandings } from './utils/surface-standing';
import { checkPanelText, checkWindow } from './utils/window-geometry';

/**
 * Surface-elevation matrix (JOV-2156).
 *
 * Measures every story in `apps/web/.storybook/stories/elevation-matrix.stories.tsx`
 * (allowed + banned nesting combinations from `.claude/rules/ui.md`
 * "Surface Elevation Rules") in both light and dark mode: which surfaces can a
 * person actually see? There are no saved pictures to go stale (JOV-17579).
 *
 * Theme switching: the Storybook preview wraps stories in a next-themes
 * provider (`attribute="class"`, storageKey `jovie-theme-storybook`,
 * `enableSystem: false`), so the theme is driven by localStorage, not
 * `prefers-color-scheme`.
 */

const STORYBOOK_THEME_STORAGE_KEY = 'jovie-theme-storybook';
const STORYBOOK_RENDER_TIMEOUT_MS = 60_000;

/** Each surface in a story, outermost first, and how it has to stand out. */
const STORIES: readonly {
  readonly name: string;
  readonly surfaces: readonly Standing[];
}[] = [
  // Allowed patterns
  { name: 'card-on-shell-canvas', surfaces: ['edge'] },
  { name: 'well-on-shell-canvas', surfaces: ['fill'] },
  { name: 'well-inside-card', surfaces: ['edge', 'fill'] },
  { name: 'drawer-card-on-shell', surfaces: ['edge'] },
  { name: 'flat-drawer-card-inside-card', surfaces: ['edge'] },
  { name: 'flat-drawer-card-inside-drawer-card', surfaces: ['edge'] },
  // The container shares the shell's tone and draws no edge of its own.
  { name: 'content-container-on-shell', surfaces: ['lost'] },
  // Banned patterns: these must keep looking broken.
  { name: 'banned-card-inside-card', surfaces: ['edge', 'edge'] },
  { name: 'banned-drawer-card-inside-card', surfaces: ['edge', 'edge'] },
  {
    name: 'banned-surface-1-on-surface-1-no-border',
    surfaces: ['lost', 'lost'],
  },
  // A see-through surface token paints nothing at all, so only its parent counts.
  { name: 'banned-surface-1-translucent', surfaces: ['lost'] },
  { name: 'banned-card-stripped-elevation', surfaces: ['lost', 'lost'] },
  { name: 'banned-surface-0-translucent', surfaces: ['edge'] },
  { name: 'banned-content-surface-card', surfaces: ['lost'] },
];
const storyId = (name: string) => `design-system-elevation-matrix--${name}`;

const THEMES = ['light', 'dark'] as const;

async function openStory(
  page: import('@playwright/test').Page,
  storyId: string,
  theme: (typeof THEMES)[number]
) {
  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
    },
    { key: STORYBOOK_THEME_STORAGE_KEY, value: theme }
  );
  // A story whose module fails to load in the Vite dev server leaves
  // #storybook-root empty forever; the loader error only reaches the browser
  // console. Capture it so an empty root reports the real cause instead of a
  // bare visibility timeout (JOV-6541 merge-group diagnosis).
  const previewErrors: string[] = [];
  const record = (text: string) => {
    if (previewErrors.length < 10) previewErrors.push(text);
  };
  page.on('pageerror', error => record(`pageerror: ${error}`));
  page.on(
    'console',
    message => message.type() === 'error' && record(message.text())
  );
  await page.goto(`/iframe.html?id=${storyId}&viewMode=story`, {
    waitUntil: 'domcontentloaded',
  });
  const root = page.locator('#storybook-root');
  await expect(root).toBeVisible({ timeout: STORYBOOK_RENDER_TIMEOUT_MS });
  try {
    await expect(root).not.toBeEmpty({ timeout: STORYBOOK_RENDER_TIMEOUT_MS });
  } catch (error) {
    if (previewErrors.length) {
      throw new Error(
        `Storybook preview did not render ${storyId}: ${previewErrors.join(' | ')}`,
        { cause: error }
      );
    }
    throw error;
  }
  return root;
}

test.describe('surface elevation matrix', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  for (const { name, surfaces } of STORIES) {
    for (const theme of THEMES) {
      test(`${name} [${theme}]`, async ({ page }) => {
        await openStory(page, storyId(name), theme);
        const canvas = page.getByTestId('elevation-canvas');
        expect(await surfaceStandings(page, canvas), name).toEqual(surfaces);
      });
    }
  }

  for (const theme of THEMES) {
    test(`the entity sidebar stands out from the shell [${theme}]`, async ({
      page,
    }) => {
      await openStory(page, storyId('entity-sidebar-shell-default'), theme);
      const canvas = page.getByTestId('elevation-canvas');
      const [panel] = await surfaceStandings(page, canvas);
      expect(panel).not.toBe('lost');
    });

    // The check proves itself: take a card's edge away and it must notice.
    test(`notices a card that loses its edge [${theme}]`, async ({ page }) => {
      await openStory(page, storyId('card-on-shell-canvas'), theme);
      await page.getByTestId('elevation-card').evaluate(card => {
        card.style.setProperty('border-color', 'transparent', 'important');
        card.style.setProperty('box-shadow', 'none', 'important');
      });
      const canvas = page.getByTestId('elevation-canvas');
      expect(await surfaceStandings(page, canvas)).not.toContain('edge');
    });
  }

  // "Should look BROKEN" sanity check: the flagship invisible-card bug must
  // actually be invisible in the banned story. If a token change makes the
  // child distinguishable, the banned story no longer documents the bug —
  // fail loudly so the story gets re-reviewed.
  test('banned surface-1-on-surface-1 is genuinely invisible (light)', async ({
    page,
  }) => {
    await openStory(
      page,
      'design-system-elevation-matrix--banned-surface-1-on-surface-1-no-border',
      'light'
    );
    const parent = page.getByTestId('surface-parent');
    const child = page.getByTestId('surface-child');
    await expect(parent).toBeVisible();

    const parentBg = await parent.evaluate(
      el => getComputedStyle(el).backgroundColor
    );
    const childStyles = await child.evaluate(el => {
      const styles = getComputedStyle(el);
      return {
        backgroundColor: styles.backgroundColor,
        borderTopWidth: styles.borderTopWidth,
        boxShadow: styles.boxShadow,
      };
    });

    expect(childStyles.backgroundColor).toBe(parentBg);
    expect(childStyles.borderTopWidth).toBe('0px');
    expect(childStyles.boxShadow).toBe('none');
  });

  // Positive invariant: an elevated Card on the shell canvas must keep its
  // border + shadow (gotcha class #8 is a card silently losing elevation).
  test('card on shell canvas keeps border and shadow (light)', async ({
    page,
  }) => {
    await openStory(
      page,
      'design-system-elevation-matrix--card-on-shell-canvas',
      'light'
    );
    const card = page.getByTestId('elevation-card');
    await expect(card).toBeVisible();

    const styles = await card.evaluate(el => {
      const computed = getComputedStyle(el);
      return {
        borderTopWidth: computed.borderTopWidth,
        boxShadow: computed.boxShadow,
      };
    });

    expect(styles.borderTopWidth).toBe('1px');
    expect(styles.boxShadow).not.toBe('none');
  });
});

test.describe('chat welcome sample matches the canonical user bubble', () => {
  for (const theme of THEMES) {
    for (const width of [390, 1200]) {
      test(`sample stays legible and rounded [${theme}, ${width}]`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 760 });
        await openStory(
          page,
          'chat-emptystate-composerregion--just-ask-docked',
          theme
        );
        const welcome = page.getByTestId('chat-empty-state-welcome');
        const bubble = page.getByTestId('chat-empty-state-sample-user');
        const reply = page.getByTestId('chat-empty-state-sample-reply');
        const composer = page.getByTestId('chat-composer-surface');
        await expect(welcome).toBeVisible();
        await expect(bubble).toBeVisible();
        await expect(reply).toBeVisible();
        await expect(composer).toBeVisible();
        await expect(bubble).toHaveAttribute('data-bubble-shape', 'pill');
        const bubbleStyle = await bubble.evaluate(element => {
          const style = getComputedStyle(element);
          return {
            background: style.backgroundColor,
            radius: Number.parseFloat(style.borderTopLeftRadius),
            height: element.getBoundingClientRect().height,
          };
        });
        expect(bubbleStyle.background).not.toBe('rgba(0, 0, 0, 0)');
        expect(bubbleStyle.radius).toBeGreaterThanOrEqual(
          bubbleStyle.height / 2
        );
        const sampleBox = (await welcome.boundingBox())!;
        const composerBox = (await composer.boundingBox())!;
        expect(sampleBox.x).toBeGreaterThanOrEqual(0);
        expect(sampleBox.x + sampleBox.width).toBeLessThanOrEqual(width);
        expect(composerBox.y).toBeGreaterThanOrEqual(
          sampleBox.y + sampleBox.height
        );
      });
    }
  }
});

// The existing elevation lane exercises the actual theme CSS and portaled
// overlays; jsdom cannot prove contrast or sidebar geometry.
test.describe('sidebar account and tooltip regressions', () => {
  configureShellNavigation();
  for (const theme of THEMES) {
    test(`tooltip contrast [${theme}]`, async ({ page }, testInfo) => {
      await openStory(page, 'ui-atoms-tooltip--sidebar-long-title', theme);
      const tooltip = page.getByTestId('tooltip-content');
      await expect(tooltip).toBeVisible();
      const contrast = await tooltip.evaluate(element => {
        const style = getComputedStyle(element);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const context = canvas.getContext('2d')!;
        const luminance = (color: string) => {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const rgb = Array.from(context.getImageData(0, 0, 1, 1).data)
            .slice(0, 3)
            .map(value => {
              const channel = value / 255;
              return channel <= 0.04045
                ? channel / 12.92
                : ((channel + 0.055) / 1.055) ** 2.4;
            });
          return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
        };
        const fg = luminance(style.color);
        const bg = luminance(style.backgroundColor);
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      });
      expect(contrast).toBeGreaterThanOrEqual(4.5);
      await testInfo.attach(`tooltip-${theme}.png`, {
        body: await page.screenshot(),
        contentType: 'image/png',
      });
    });

    for (const state of ['expanded', 'narrow', 'collapsed']) {
      test(`compact account ${state} [${theme}]`, async ({
        page,
      }, testInfo) => {
        await openStory(
          page,
          `organisms-sidebaridentitygroup--${state}`,
          theme
        );
        const panel = page.getByTestId('sidebar-user-panel');
        const account = panel.getByRole('button');
        const profile = panel.getByRole('link', {
          name: 'Public Profile jov.ie/timwhite',
        });
        await expect(account).toBeVisible();
        await expect(profile).toHaveAttribute('href', '/timwhite');
        const initial = (await panel.boundingBox())!;
        const accountBox = (await account.boundingBox())!;
        const profileBox = (await profile.boundingBox())!;
        if (state !== 'collapsed') {
          expect(
            Math.abs(
              accountBox.y +
                accountBox.height / 2 -
                profileBox.y -
                profileBox.height / 2
            )
          ).toBeLessThan(1);
          expect(initial.height).toBeLessThanOrEqual(52);
        }
        expect(profileBox.x).toBeGreaterThanOrEqual(initial.x);
        expect(profileBox.x + profileBox.width).toBeLessThanOrEqual(
          initial.x + initial.width
        );
        await account.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menu')).toBeVisible();
        await expect(
          page.getByRole('menuitem', { name: /Settings/ }).first()
        ).toBeVisible();
        expect(await panel.boundingBox()).toEqual(initial);
        await page.keyboard.press('Escape');
        await expect(account).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(profile).toBeFocused();
        await expect(page.getByRole('tooltip')).toContainText(
          'jov.ie/timwhite'
        );
        expect(await panel.boundingBox()).toEqual(initial);
        await page.keyboard.press('Escape');
        await testInfo.attach(`account-${state}-${theme}.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
      });
    }
  }
});

test.describe('two opportunity formats near the composer', () => {
  for (const theme of THEMES) {
    for (const width of [1200, 390]) {
      test(`compact suggestions dock and yield to picker [${theme}, ${width}]`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 760 });
        await openStory(
          page,
          'chat-emptystate-composerregion--above-composer',
          theme
        );
        const suggestion = page.getByRole('button', {
          name: 'Review your release checklist',
        });
        const surface = page.getByTestId('chat-composer-surface');
        await expect(suggestion).toBeVisible();
        const row = (await suggestion.boundingBox())!;
        const composer = (await surface.boundingBox())!;
        expect(row.height).toBeLessThanOrEqual(32);
        expect(composer.y - row.y - row.height).toBeGreaterThanOrEqual(0);
        expect(composer.y - row.y - row.height).toBeLessThanOrEqual(40);
        await page.getByRole('button', { name: 'Attachment options' }).click();
        await expect(page.getByRole('menu')).toBeVisible();
        await expect(suggestion).toBeHidden();
        await page.keyboard.press('Escape');
        await expect(suggestion).toBeVisible();
        await suggestion.click();
        await expect(page.getByLabel('Chat Message Input')).toHaveValue(
          'Review your release checklist'
        );
      });
    }
    test(`editorial retains full context [${theme}]`, async ({ page }) => {
      await openStory(page, 'organisms-opportunitycard--editorial', theme);
      await expect(page.getByRole('article')).toHaveAttribute(
        'data-opportunity-format',
        'editorial'
      );
      await expect(
        page.getByRole('heading', { name: 'Review your release checklist' })
      ).toBeVisible();
      await expect(
        page.getByText('Check artwork, credits and links before the release.')
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Review Release' })
      ).toBeVisible();
    });
  }
});

test.describe('unified composer palette and dictation feedback', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  for (const theme of THEMES) {
    for (const width of [1200, 390]) {
      test(`shared entries and microphone recovery [${theme}, ${width}]`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width, height: 760 });
        await page.addInitScript(() => {
          class DeniedRecognition {
            onerror: ((event: { error: string }) => void) | null = null;
            start() {
              queueMicrotask(() => this.onerror?.({ error: 'not-allowed' }));
            }
            stop() {}
            abort() {}
          }
          Object.defineProperty(window, 'SpeechRecognition', {
            configurable: true,
            value: DeniedRecognition,
          });
        });
        await openStory(page, 'jovie-components-chatinput--docked', theme);
        const textarea = page.getByLabel('Chat Message Input');
        const surface = page.getByTestId('chat-composer-surface');
        await expect(textarea).toBeVisible();
        await page.getByRole('button', { name: 'Attachment options' }).click();
        await expect(page.getByRole('listbox')).toBeVisible();
        const plusItems = await page.getByRole('option').allTextContents();
        expect(plusItems[0]).toContain('Attach Files');
        const filter = page.getByLabel('Filter Commands And References');
        await expect(filter).toBeFocused();
        await testInfo.attach(`plus-${theme}-${width}.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
        await filter.fill('audio');
        await expect(
          page.getByRole('option', { name: /Upload audio/ })
        ).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(textarea).toBeFocused();
        await expect(textarea).toHaveValue('');
        await textarea.fill('/');
        await expect(page.getByRole('listbox')).toBeVisible();
        expect(await page.getByRole('option').allTextContents()).toEqual(
          plusItems
        );
        await textarea.fill('/audio');
        await expect(
          page.getByRole('option', { name: /Upload audio/ })
        ).toBeVisible();
        await page.keyboard.press('Escape');
        await textarea.fill('');
        await expect(surface).toHaveCSS('transform', 'none');
        const initial = await surface.boundingBox();
        await page.getByTestId('dictation-toggle').click();
        const alert = page.getByRole('alert');
        await expect(alert).toContainText('Microphone access was denied');
        expect(await surface.boundingBox()).toEqual(initial);
        const alertBox = (await alert.boundingBox())!;
        expect(alertBox.y + alertBox.height).toBeLessThanOrEqual(initial!.y);
        expect(alertBox.x).toBeGreaterThanOrEqual(0);
        expect(alertBox.x + alertBox.width).toBeLessThanOrEqual(width);
        await testInfo.attach(`microphone-error-${theme}-${width}.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
        await page.getByRole('button', { name: 'Dismiss' }).click();
        await expect(alert).not.toBeVisible();
        expect(await surface.boundingBox()).toEqual(initial);
      });
    }
  }
});

test.describe('desktop header shares the traffic-light row', () => {
  configureShellNavigation();
  for (const width of [1200, 390]) {
    test(`aligned controls and title at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 760 });
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.dataset.desktopRuntime = 'electron';
        });
      });
      await openStory(
        page,
        'organisms-appshellframe--header-alignment',
        'light'
      );
      const toggle = page.getByTestId('electron-sidebar-toggle');
      const heading = page.getByRole('heading', { name: 'New Chat' });
      await expect(toggle).toBeVisible();
      await expect(heading).toBeVisible();
      // JOV-7207: exactly one visible left-sidebar action across all shell
      // owners. The desktop window-control group owns it; the page header
      // must not mount a second control for the same action.
      await expect(page.locator('[data-rail-toggle="left"]')).toHaveCount(1);
      const metrics = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const token = (name: string) => {
          const parsed = Number.parseFloat(root.getPropertyValue(name).trim());
          return Number.isFinite(parsed) ? parsed : 0;
        };
        const header = document.querySelector(
          '[data-top-spacing-owner="shell-header"]'
        )!;
        const innerRow = header.querySelector('div')!;
        return {
          controlsWidth: token('--electron-controls-width'),
          headerX: header.getBoundingClientRect().x,
          innerPaddingLeft: Number.parseFloat(
            getComputedStyle(innerRow).paddingLeft
          ),
        };
      });
      const assertGeometry = async () => {
        const title = (await heading.boundingBox())!;
        const control = (await toggle.boundingBox())!;
        const headerX = (await page
          .getByTestId('dashboard-header')
          .boundingBox())!.x;
        // One shared top row: control and title share a centerline (1px
        // tolerance; no content-inset allowance — the inset no longer
        // surrounds the header).
        expect(
          Math.abs(title.y + title.height / 2 - control.y - control.height / 2)
        ).toBeLessThanOrEqual(1);
        // The title starts at the shared safe-area boundary — the controls'
        // occupied right edge or the header's own origin, whichever is
        // further right — plus the canonical row padding. Bounded on BOTH
        // sides so excess dead space fails.
        const expectedTitleX =
          Math.max(headerX, metrics.controlsWidth) + metrics.innerPaddingLeft;
        expect(title.x).toBeGreaterThanOrEqual(expectedTitleX - 1);
        expect(title.x).toBeLessThanOrEqual(expectedTitleX + 1);
        expect(
          await heading.evaluate(el => el.scrollWidth <= el.clientWidth)
        ).toBe(true);
        expect(title.x + title.width).toBeLessThanOrEqual(width);
        await expect(page.getByTestId('dashboard-header')).toHaveCSS(
          '-webkit-app-region',
          'drag'
        );
        await expect(toggle).toHaveCSS('-webkit-app-region', 'no-drag');
        await expect(
          page.getByRole('button', {
            name: width < 1024 ? 'Page Actions' : 'Help',
          })
        ).toHaveCSS('-webkit-app-region', 'no-drag');
      };
      await assertGeometry();
      if (width > 1024) {
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-label', 'Expand sidebar');
        await expect(page.locator('[data-app-shell-sidebar-mount]')).toHaveCSS(
          'width',
          '0px'
        );
        await assertGeometry();
        // The keyboard shortcut changes the sidebar exactly once.
        await page.keyboard.press('[');
        await expect(toggle).toHaveAttribute('aria-label', 'Collapse sidebar');
        await assertGeometry();
      }
    });
  }
  test('browser retains its normal page header', async ({ page }) => {
    await openStory(page, 'organisms-appshellframe--header-alignment', 'light');
    await expect(page.getByTestId('electron-titlebar-row')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'New Chat' })).toBeVisible();
    await expect(page.getByTestId('dashboard-header')).toHaveCSS(
      '-webkit-app-region',
      'none'
    );
  });
});

test.describe('central runtime notifications', () => {
  test('desktop update stays pending and is actionable only in the sidebar', async ({
    page,
  }) => {
    await installDesktopUpdateFixture(page);
    await openStory(
      page,
      'dashboard-navigation-customer-rail--runtime-update',
      'light'
    );
    await expect
      .poll(() => desktopUpdateListener(page, 'available'))
      .toBe('function');
    await fireDesktopUpdate(page, 'available');
    await expect(
      page.getByRole('button', { name: 'Download update' })
    ).toBeDisabled();
    await expect(page.getByTestId('runtime-update-pill')).toHaveCount(0);
    // Scope to the Home nav row — the rail bell also carries
    // data-navigation-item-id="home" with a qualified accessible name.
    await expect(
      page.locator(
        'a[data-navigation-item-id="home"]:not([data-inbox-attention])'
      )
    ).toHaveAttribute('href', '/app');
    await expect(
      page.getByRole('link', { name: /App Update Available/ })
    ).toHaveCount(0);
    await fireDesktopUpdate(page, 'downloaded');
    await expect(
      page.getByRole('button', { name: 'Restart to update' })
    ).toBeEnabled();
    await expect(page.getByTestId('runtime-update-pill')).toHaveCount(0);
    expect(await desktopUpdateInstalls(page)).toBe(0);
    await page.getByRole('button', { name: 'Restart to update' }).click();
    expect(await desktopUpdateInstalls(page)).toBe(1);
  });
});

test.describe('sidebar attention and Settings header', () => {
  configureShellNavigation();
  test('legacy admin keeps its default-flags fallback Home bell', async ({
    page,
  }) => {
    await openStory(page, 'organisms-unifiedsidebar--legacy-admin', 'light');
    // #29002 keeps legacy admin off the flat pen rail, so its fallback Home
    // bell is the search-slot command, not the header action row (the colocated
    // UnifiedSidebar.test.tsx owner table asserts the same split). It keeps the
    // qualified Home name (never bare exact "Home").
    await expect(
      page.locator('[data-sidebar-search-slot]').getByRole('link', {
        name: /Home —/,
      })
    ).toHaveAttribute('href', '/app');
    await expect(
      page.locator('[data-sidebar-header-actions]').getByRole('link', {
        name: /Home —/,
      })
    ).toHaveCount(0);
    await expect(page.locator('[data-sidebar-search-divider]')).toHaveCount(0);
  });

  test('mobile brand actions leave the collapse control at the row edge', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await openStory(page, 'organisms-unifiedsidebar--dashboard', 'light');
    const mobile = page.getByRole('dialog');
    const row = mobile.locator('[data-sidebar-brand-row]');
    const collapse = mobile.getByRole('button', {
      name: 'Collapse sidebar',
      exact: true,
    });
    const search = mobile.getByRole('button', {
      name: /Search Jovie$/,
      exact: true,
    });
    await expect(collapse).toBeVisible();
    const bounds = (await row.boundingBox())!;
    const control = (await collapse.boundingBox())!;
    const action = (await search.boundingBox())!;
    expect(
      Math.abs(bounds.x + bounds.width - control.x - control.width)
    ).toBeLessThanOrEqual(2);
    expect(control.x).toBeGreaterThanOrEqual(action.x + action.width);
  });

  test('demo search fills its own row and the header owns the Home bell', async ({
    page,
  }) => {
    await openStory(page, 'organisms-unifiedsidebar--demo', 'light');
    const row = page.locator('[data-sidebar-search-row="global"]');
    const search = row.getByRole('button', { name: /Search Jovie$/ });
    await expect(
      page.getByRole('button', { name: /Search Jovie$/ })
    ).toHaveCount(1);
    await expect(search).toBeVisible();
    await expect(page.locator('[data-sidebar-search-divider]')).toHaveCount(0);

    const shell = (await row.boundingBox())!;
    const trigger = (await search.boundingBox())!;
    const [left, right] = await row.evaluate(el => {
      const style = getComputedStyle(el);
      return [
        Number.parseFloat(style.paddingLeft),
        Number.parseFloat(style.paddingRight),
      ];
    });
    expect(trigger.width).toBeGreaterThan(shell.width / 2);
    expect(Math.abs(trigger.x - shell.x - left)).toBeLessThanOrEqual(2);
    expect(
      Math.abs(shell.x + shell.width - right - trigger.x - trigger.width)
    ).toBeLessThanOrEqual(2);

    const bell = page
      .locator('[data-sidebar-header-actions]')
      .getByRole('link', { name: /Home —/ });
    await expect(page.getByRole('link', { name: /Home —/ })).toHaveCount(1);
    await expect(bell).toBeVisible();
    await expect(bell).toHaveAttribute('href', '/app');
  });

  test('headerless media routes retain a window-control safe area', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 760 });
    await page.addInitScript(() => {
      document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.dataset.desktopRuntime = 'electron';
      });
    });
    await openStory(
      page,
      'organisms-appshellframe--route-owned-header',
      'light'
    );
    const control = (await page
      .getByTestId('electron-sidebar-toggle')
      .boundingBox())!;
    const action = (await page
      .getByRole('button', { name: 'Route header action' })
      .boundingBox())!;
    expect(action.y).toBeGreaterThanOrEqual(control.y + control.height);
  });
  for (const width of [1200, 390]) {
    test(`Settings title shares native band at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 760 });
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          document.documentElement.dataset.desktopRuntime = 'electron';
        });
      });
      await openStory(
        page,
        'organisms-appshellframe--settings-header-alignment',
        'light'
      );
      const toggle = page.getByTestId('electron-sidebar-toggle');
      const heading = page.getByRole('heading', {
        name: 'Account',
        exact: true,
      });
      await expect(heading).toHaveCount(1);
      const verify = async () => {
        const title = (await heading.boundingBox())!;
        const control = (await toggle.boundingBox())!;
        expect(
          Math.abs(title.y + title.height / 2 - control.y - control.height / 2)
        ).toBeLessThanOrEqual(2);
        const forward = (await page
          .getByTestId('electron-nav-forward')
          .boundingBox())!;
        expect(title.x - forward.x - forward.width).toBe(14);
        expect(
          await heading.evaluate(el => el.scrollWidth <= el.clientWidth)
        ).toBe(true);
        await expect(
          page.getByText('Security, theme, and notifications.')
        ).toBeVisible();
        await expect(
          page.getByRole('button', {
            name: width < 1024 ? 'Page Actions' : 'Save',
          })
        ).toBeVisible();
      };
      await verify();
      if (width > 1024) {
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-label', 'Expand sidebar');
        await verify();
      }
    });
  }
  for (const theme of THEMES) {
    test(`the sidebar brand row has Home and search is the first row [${theme}]`, async ({
      page,
    }) => {
      await openStory(page, 'organisms-unifiedsidebar--dashboard', theme);
      const row = page.locator('[data-sidebar-brand-row]');
      const inbox = row.getByRole('link', { name: /Home —/ });
      const search = page.getByRole('button', { name: /Search Jovie$/ });
      await expect(inbox).toHaveAttribute('href', '/app');
      // One search, the sidebar's first content row, never in the brand row
      // (JOV-16959).
      await expect(search).toHaveCount(1);
      await expect(
        row.getByRole('button', { name: /Search Jovie$/ })
      ).toHaveCount(0);
      await expect(
        page.locator('[data-sidebar-search-row="global"]')
      ).toContainText('Search');
      await expect(
        page.getByRole('link', { name: 'Home', exact: true })
      ).toHaveCount(1);
      // Current navigation groups Calendar within Work. Preserve every
      // canonical destination exposed by this default-flags story.
      for (const [name, href] of [
        ['Work', '/app/library'],
        ['Audience', '/app/contacts?tab=audience'],
        // Profile (formerly Identity, 2026-12-05) is part of the default-flags
        // navigation.
        ['Profile', '/app/presence'],
      ]) {
        const destination = page.getByRole('link', { name, exact: true });
        await expect(destination).toBeVisible();
        await expect(destination).toHaveAttribute('href', href);
      }
    });
  }
});

for (const width of [1440, 800])
  for (const desktop of [false, true]) {
    test(`shell scroll and title geometry at ${width}px in ${desktop ? 'Electron' : 'web'}`, async ({
      page,
    }, testInfo) => {
      const capture = async (state: string) => {
        await page.mouse.move(width - 2, 400);
        await testInfo.attach(`${state}-${width}.png`, {
          body: await page.screenshot(),
          contentType: 'image/png',
        });
      };
      await page.setViewportSize({ width, height: width === 800 ? 600 : 900 });
      if (desktop)
        await page.addInitScript(() => {
          document.addEventListener('DOMContentLoaded', () => {
            document.documentElement.dataset.desktopRuntime = 'electron';
          });
        });
      await openStory(page, 'organisms-appshellframe--window-geometry', 'dark');
      const panel = page.locator('#main-content');
      const scroll = page.getByTestId('listener-scroll');
      const last = scroll.locator('tbody tr').last();
      for (const pinned of desktop ? [false, true] : [false])
        for (const fullscreen of desktop ? [false, true] : [false]) {
          if (desktop) {
            await checkWindow(page, pinned, fullscreen);
            const forward = (await page
              .getByTestId('electron-nav-forward')
              .boundingBox())!;
            const title = (await panel.getByRole('heading').boundingBox())!;
            expect(title.x - forward.x - forward.width).toBe(14);
            expect(title.y + title.height / 2).toBeCloseTo(30, 0);
          }
          await scroll.evaluate(el => {
            el.scrollTop = el.scrollHeight;
          });
          await expect(last).toBeInViewport({ ratio: 1 });
          const bottom = await panel.evaluate(
            el => el.getBoundingClientRect().bottom
          );
          expect(
            bottom -
              (await last.evaluate(el => el.getBoundingClientRect().bottom))
          ).toBeCloseTo(8, 0);
          await checkPanelText(panel);
          if (desktop && !(fullscreen && pinned)) {
            await capture(
              fullscreen ? 'fullscreen' : pinned ? 'open' : 'hidden'
            );
          }
        }
      if (!desktop) return;
      if (width === 800) {
        await page.getByRole('button', { name: 'Page Actions' }).click();
        await expect(
          page.getByRole('button', { name: 'Export' })
        ).toBeVisible();
        await page.keyboard.press('Escape');
      }
      await page.getByRole('button', { name: 'Show details' }).click();
      const drawer = page.getByRole('complementary', {
        name: 'Listener details',
      });
      const close = page.getByTestId('drawer-header-close');
      await expect(close).toBeVisible();
      await checkWindow(page, false, false);
      const box = (await close.boundingBox())!;
      expect(box.y + box.height / 2).toBeCloseTo(30, 0);
      expect(
        (await drawer.evaluate(el => el.getBoundingClientRect().right)) -
          box.x -
          box.width
      ).toBeCloseTo(17, 0);
      await checkPanelText(drawer);
      await capture('inspector');
      await checkWindow(page, true, false);
      await capture('pinned-inspector');
      const title = panel.getByRole('heading');
      await title.evaluate(el => {
        el.textContent = 'An unusually long collection title '.repeat(8);
      });
      await expect(title).toHaveCSS('text-overflow', 'ellipsis');
      expect(await title.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(
        true
      );
      const boxTitle = (await title.boundingBox())!;
      const actions = (await page
        .locator('[data-shell-primary-action]')
        .boundingBox())!;
      expect(boxTitle.x + boxTitle.width).toBeLessThan(actions.x);
    });
  }
