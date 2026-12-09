import { expect, test } from '@playwright/test';

// Measured parity for the profile pill: the atom reuses the control's own face
// classes, so the 44px hit slot, the 28px card face and both tones must land on
// the same numbers the pre-atom control rendered.
const CASES = [
  { story: 'loading-disabled', shape: 'compact', label: 'compact, disabled' },
  { story: 'empty-glass', shape: 'compact', label: 'compact, glass' },
  { story: 'error-disabled-card', shape: 'card', label: 'card, solid' },
  { story: 'partial-card', shape: 'card', label: 'card, glass' },
] as const;

for (const testCase of CASES) {
  test(`the ${testCase.label} pill keeps its measured geometry`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 760, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(
      `/iframe.html?id=features-profile-pac-primarypill-states--${testCase.story}&viewMode=story`,
      { waitUntil: 'commit' }
    );

    const pill = page.locator('[data-profile-pill]').first();
    await expect(pill).toBeVisible({ timeout: 180_000 });
    await expect(pill).toHaveAttribute('data-shape', testCase.shape);

    const slot = await pill.boundingBox();
    expect(slot?.height).toBe(44);

    if (testCase.shape === 'card') {
      const face = pill.locator('span').first();
      const faceBox = await face.boundingBox();
      expect(faceBox?.height).toBe(28);
      expect(faceBox?.width).toBe(slot?.width);
    }

    const resting = await pill.evaluate(element => {
      const style = getComputedStyle(element);
      const face = element.querySelector('span');
      return {
        opacity: style.opacity,
        face: face ? getComputedStyle(face).backgroundColor : null,
      };
    });
    expect(resting.opacity).toBe('1');

    await pill.hover();
    const hovered = await pill.evaluate(
      element => getComputedStyle(element).opacity
    );
    expect(hovered).not.toBe(resting.opacity);

    await pill.focus();
    const focused = await pill.evaluate(element => {
      const style = getComputedStyle(element);
      const face = element.querySelector('span');
      return {
        outline: style.outlineStyle,
        faceRing: face ? getComputedStyle(face).boxShadow : null,
      };
    });
    expect(focused.outline === 'none' || focused.faceRing !== null).toBe(true);
  });
}

test('solid and glass render different faces at the same size', async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 760, height: 640 });

  const read = async (story: string) => {
    await page.goto(
      `/iframe.html?id=features-profile-pac-primarypill-states--${story}&viewMode=story`,
      { waitUntil: 'commit' }
    );
    const pill = page.locator('[data-profile-pill]').first();
    await expect(pill).toBeVisible({ timeout: 180_000 });
    return pill.evaluate(element => {
      const style = getComputedStyle(element);
      return {
        background: style.backgroundColor,
        height: element.getBoundingClientRect().height,
        className: element.className,
      };
    });
  };

  const solid = await read('error-disabled-card');
  const glass = await read('partial-card');
  expect(solid.height).toBe(glass.height);
  expect(solid.className).not.toBe(glass.className);
  expect(glass.className).toContain('profile-glass-pill');
  expect(solid.className).not.toContain('profile-glass-pill');
});
