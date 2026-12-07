import { expect, type Locator, test } from '@playwright/test';

/**
 * The canonical DSP stack's +N list stays reachable, scrollable and readable
 * from the keyboard and by pointer, at the default and a doubled root size,
 * on a short desktop viewport and a phone. The story is the release header
 * with six live DSPs and one missing (Tidal), so the stack shows three marks
 * and "+4".
 */
const STORY =
  'organisms-releasesidebar-releasesidebarsections--dsp-scrollable-details';

const CASES = [
  {
    id: 'mobile-root16',
    width: 390,
    height: 615,
    root: 16,
    activation: 'pointer',
    pinBottom: false,
    overflows: false,
  },
  {
    id: 'mobile-root32',
    width: 390,
    height: 615,
    root: 32,
    activation: 'Space',
    pinBottom: false,
    overflows: null,
  },
  {
    id: 'short-release-header-root32',
    width: 1440,
    height: 360,
    root: 32,
    activation: 'Enter',
    pinBottom: true,
    overflows: true,
  },
] as const;

async function scrollGeometry(scroller: Locator) {
  return scroller.evaluate(element => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop,
  }));
}

async function paint(target: Locator) {
  return target.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    const document = element.ownerDocument;
    return {
      bounds: bounds.toJSON(),
      inViewport:
        bounds.width > 0 &&
        bounds.height > 0 &&
        bounds.left >= 0 &&
        bounds.right <= document.documentElement.clientWidth &&
        bounds.top >= 0 &&
        bounds.bottom <= document.documentElement.clientHeight,
      hit: element.contains(
        document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2
        )
      ),
    };
  });
}

for (const scenario of CASES) {
  test(`DSP +N list stays reachable in ${scenario.id}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({
      width: scenario.width,
      height: scenario.height,
    });
    await page.goto(`/iframe.html?id=${STORY}&viewMode=story`, {
      waitUntil: 'domcontentloaded',
    });
    await page.addStyleTag({
      content: `html { font-size: ${scenario.root}px !important; }`,
    });
    await expect(page.locator('html')).toHaveCSS(
      'font-size',
      `${scenario.root}px`
    );
    if (scenario.pinBottom) {
      await page.addStyleTag({
        content:
          '#storybook-root { position: fixed; bottom: 8px; left: 0; right: 0; }',
      });
    }
    await page.evaluate(() => document.fonts.ready);

    const stack = page.locator('[data-dsp-badge-stack]').first();
    await expect(stack).toHaveAttribute('data-muted', 'true');
    const trigger = stack.getByRole('button', { name: /^Show \d+ more$/ });
    await expect(trigger).toBeVisible();
    await expect(trigger).toHaveText('+4');

    if (scenario.activation === 'pointer') await trigger.click();
    else {
      await trigger.focus();
      await expect(trigger).toBeFocused();
      await trigger.press(scenario.activation);
    }

    const list = page.getByRole('list', { name: 'All items' });
    await expect(list).toBeVisible();
    if (scenario.activation !== 'pointer') await expect(list).toBeFocused();
    const scroller = page
      .locator('[data-slot="common-dropdown-scroll-body"]')
      .filter({ has: list });

    const initial = await scrollGeometry(scroller);
    expect(initial.clientHeight).toBeGreaterThan(0);
    if (scenario.overflows === true) {
      expect(initial.scrollHeight).toBeGreaterThan(initial.clientHeight);
      await expect(scroller).toHaveAttribute('data-fade-bottom', 'true');
    } else if (scenario.overflows === false) {
      expect(initial.scrollHeight).toBeLessThanOrEqual(initial.clientHeight);
    }

    if (scenario.activation === 'pointer') await list.focus();
    await page.keyboard.press('PageDown');
    if (scenario.overflows === true) {
      await expect
        .poll(async () => (await scrollGeometry(scroller)).scrollTop)
        .toBeGreaterThan(0);
    }
    await page.keyboard.press('End');
    await expect
      .poll(async () => {
        const state = await scrollGeometry(scroller);
        return Math.abs(
          state.scrollHeight - state.clientHeight - state.scrollTop
        );
      })
      .toBeLessThan(2);
    await expect(list).toBeFocused();

    // Missing DSPs sort last and keep their status in words, not color alone.
    const lastRow = list.getByRole('listitem').last();
    await expect(lastRow).toHaveAttribute('aria-disabled', 'true');
    const lastLabel = lastRow.getByText(/^Tidal$/i);
    const lastStatus = lastRow.getByText('Missing', { exact: true });
    await expect(list.getByText('Live', { exact: true })).toHaveCount(6);
    for (const target of [lastLabel, lastStatus]) {
      await expect
        .poll(async () => {
          const state = await paint(target);
          return state.inViewport && state.hit;
        })
        .toBe(true);
    }
    const final = await scrollGeometry(scroller);
    expect(final.scrollWidth).toBeLessThanOrEqual(final.clientWidth);

    const screenshot = info.outputPath('dsp-overflow-list.png');
    await page.screenshot({ path: screenshot, fullPage: true });
    await info.attach('dsp-overflow-list.png', {
      path: screenshot,
      contentType: 'image/png',
    });
    await info.attach('native-scroll.json', {
      body: JSON.stringify({
        scenario: scenario.id,
        initial,
        final,
        last: await paint(lastLabel),
        status: await paint(lastStatus),
      }),
      contentType: 'application/json',
    });

    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}
