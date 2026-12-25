import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

function readFocusPaint(controls: Locator) {
  return controls.evaluateAll(elements =>
    elements.map(element => {
      const style = getComputedStyle(element);
      return {
        outline: style.outlineStyle === 'none' ? '' : style.outline,
        shadow: style.boxShadow,
        border: style.borderColor,
      };
    })
  );
}

export async function captureKeyboardControls(
  page: Page,
  testInfo: TestInfo,
  scope: Locator
) {
  const controls = scope.locator(
    'a[href], button:not([disabled]), input:not([disabled])'
  );
  const idle = await readFocusPaint(controls);
  // Sign-in step one: Google, Apple, email, Trouble, Terms, Privacy (Pen odZZY).
  expect(idle.length).toBeGreaterThanOrEqual(6);
  const reached = new Set<number>();
  // Safari's default Tab policy skips links and buttons. Option–Tab
  // traverses all controls without changing the browser's preferences.
  const nextControl = testInfo.project.name === 'webkit' ? 'Alt+Tab' : 'Tab';

  for (
    let step = 0;
    step < idle.length * 2 + 4 && reached.size < idle.length;
    step++
  ) {
    await page.keyboard.press(nextControl);
    const focused = await controls.evaluateAll(elements =>
      elements.findIndex(element => element === document.activeElement)
    );
    if (focused < 0 || reached.has(focused)) continue;

    const control = controls.nth(focused);
    await expect(control).toBeInViewport();
    await expect(control).toHaveJSProperty('tabIndex', 0);
    await expect
      .poll(async () => (await readFocusPaint(controls))[focused], {
        message: `Keyboard control ${focused} must paint a focus indicator`,
      })
      .not.toEqual(idle[focused]);

    reached.add(focused);
    await testInfo.attach(`keyboard-control-${focused}`, {
      body: await page.screenshot({
        fullPage: !(await page.getByRole('dialog').isVisible()),
      }),
      contentType: 'image/png',
    });
  }

  expect(
    reached.size,
    'Every enabled auth control must be reachable with Tab'
  ).toBe(idle.length);
}
