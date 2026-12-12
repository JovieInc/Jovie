import { expect, type Locator, type Page, test } from '@playwright/test';

// Measured parity for the profile pill. The atom reuses the control's own face
// classes, so the 44px hit slot, the 28px card face and the two compact tones
// must land on the same numbers and the same paint the pre-atom control had.
//
// The card shape only paints inside `.profile-mode-card`, which owns the
// `--profile-mode-card-cta-*` tokens; the card stories render inside that host.
const STORY_ID = 'features-profile-pac-primarypill-states';

const storyUrl = (id: string) =>
  `/iframe.html?id=${STORY_ID}--${id}&viewMode=story`;

type Metrics = {
  tag: string;
  slot: { height: number; width: number };
  opacity: number;
  cursor: string;
  disabled: boolean;
  className: string;
  face: {
    height: number;
    width: number;
    opacity: number;
    background: string;
    boxShadow: string;
  } | null;
};

async function open(page: Page, id: string): Promise<Locator> {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(storyUrl(id), { waitUntil: 'commit' });
  const pill = page.locator('[data-profile-pill]').first();
  await expect(pill).toBeVisible({ timeout: 180_000 });
  return pill;
}

async function measure(pill: Locator): Promise<Metrics> {
  return pill.evaluate(element => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const faceElement = element.querySelector(':scope > span');
    const faceBox = faceElement?.getBoundingClientRect() ?? null;
    const faceStyle = faceElement ? getComputedStyle(faceElement) : null;
    return {
      tag: element.tagName.toLowerCase(),
      slot: { height: box.height, width: box.width },
      opacity: Number(style.opacity),
      cursor: style.cursor,
      disabled:
        (element as HTMLButtonElement).disabled === true ||
        element.getAttribute('aria-disabled') === 'true',
      className: element.className,
      face: faceElement
        ? {
            height: faceBox?.height ?? 0,
            width: faceBox?.width ?? 0,
            opacity: Number(faceStyle?.opacity ?? 1),
            background: faceStyle?.backgroundColor ?? '',
            boxShadow: faceStyle?.boxShadow ?? 'none',
          }
        : null,
    };
  });
}

async function settledOpacity(
  pill: Locator,
  target: 'slot' | 'face'
): Promise<number> {
  return pill.evaluate((element, which) => {
    const subject =
      which === 'face' ? element.querySelector(':scope > span') : element;
    return subject ? Number(getComputedStyle(subject).opacity) : -1;
  }, target);
}

test('the compact slot is the control and measures 44px in both tones', async ({
  page,
}) => {
  test.setTimeout(240_000);

  for (const id of ['compact-solid', 'compact-glass'] as const) {
    const pill = await open(page, id);
    const metrics = await measure(pill);

    expect(metrics.slot.height).toBe(44);
    expect(metrics.face).toBeNull();
    expect(metrics.opacity).toBe(1);
    expect(metrics.disabled).toBe(false);
  }
});

test('the card face sits inside the 44px slot at 28px and spans its width', async ({
  page,
}) => {
  test.setTimeout(240_000);

  for (const id of ['card-solid', 'card-glass', 'partial-card'] as const) {
    const pill = await open(page, id);
    await expect(pill).toHaveAttribute('data-shape', 'card');
    const metrics = await measure(pill);

    expect(metrics.slot.height).toBe(44);
    expect(metrics.face).not.toBeNull();
    expect(metrics.face?.height).toBe(28);
    expect(metrics.face?.width).toBe(metrics.slot.width);
    expect(metrics.opacity).toBe(1);
  }
});

test('the card face resolves the mode-card CTA token inside its host', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const pill = await open(page, 'card-solid');
  const resolved = await pill.evaluate(element => {
    const host = element.closest('.profile-mode-card');
    const probe = document.createElement('div');
    probe.style.color = getComputedStyle(host as Element).getPropertyValue(
      '--profile-mode-card-cta-bg'
    );
    document.body.appendChild(probe);
    const token = getComputedStyle(probe).color;
    probe.remove();
    const face = element.querySelector(':scope > span');
    return {
      hostFound: host !== null,
      token,
      facePaint: face ? getComputedStyle(face).backgroundColor : '',
    };
  });

  expect(resolved.hostFound).toBe(true);
  expect(resolved.facePaint).not.toBe('rgba(0, 0, 0, 0)');
  expect(resolved.facePaint).toBe(resolved.token);
});

test('hover moves the opacity on the element that owns the face', async ({
  page,
}) => {
  test.setTimeout(240_000);

  // Compact: the control is the face, so the control dims and there is no
  // inner element to change.
  const compact = await open(page, 'compact-solid');
  await compact.hover();
  await expect
    .poll(() => settledOpacity(compact, 'slot'), { timeout: 10_000 })
    .toBe(0.9);
  expect(await settledOpacity(compact, 'face')).toBe(-1);

  // Card: the face dims inside the slot; the slot itself keeps full opacity so
  // the hit area and the paint are measurably separate.
  const card = await open(page, 'card-solid');
  await card.hover();
  await expect
    .poll(() => settledOpacity(card, 'face'), { timeout: 10_000 })
    .toBe(0.9);
  expect(await settledOpacity(card, 'slot')).toBe(1);
});

test('a disabled pill reports disabled and paints its own opacity', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const compact = await open(page, 'loading-disabled');
  await expect(compact).toBeDisabled();
  const compactMetrics = await measure(compact);
  expect(compactMetrics.disabled).toBe(true);
  expect(compactMetrics.opacity).toBe(0.6);

  // The card's disabled dim lives on the face, and the slot carries the
  // not-allowed affordance.
  const card = await open(page, 'error-disabled-card');
  await expect(card).toBeDisabled();
  const cardMetrics = await measure(card);
  expect(cardMetrics.disabled).toBe(true);
  expect(cardMetrics.opacity).toBe(1);
  expect(cardMetrics.face?.opacity).toBe(0.6);
  expect(cardMetrics.cursor).toBe('not-allowed');
});

test('keyboard focus paints the ring on the element that carries the face', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const compact = await open(page, 'compact-solid');
  await compact.focus();
  const compactRing = await compact.evaluate(
    element => getComputedStyle(element).boxShadow
  );
  expect(compactRing).not.toBe('none');

  const card = await open(page, 'card-solid');
  await card.focus();
  const cardRing = await card.evaluate(element => {
    const face = element.querySelector(':scope > span');
    return {
      slot: getComputedStyle(element).boxShadow,
      face: face ? getComputedStyle(face).boxShadow : 'none',
    };
  });
  expect(cardRing.face).not.toBe('none');
});

test('the solid and glass compact tones paint differently at the same size', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const solid = await measure(await open(page, 'compact-solid'));
  const glass = await measure(await open(page, 'compact-glass'));

  expect(solid.slot.height).toBe(glass.slot.height);
  expect(glass.className).toContain('profile-glass-pill');
  expect(solid.className).not.toContain('profile-glass-pill');
  expect(solid.className).toContain('bg-btn-primary');
});

test('the card shape ignores tone, by the control contract it was extracted from', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const solid = await measure(await open(page, 'card-solid'));
  const glass = await measure(await open(page, 'card-glass'));

  expect(solid.className).toBe(glass.className);
  expect(solid.face?.background).toBe(glass.face?.background);
  expect(solid.slot).toEqual(glass.slot);
});

test('routed pills keep link semantics, a real destination and the geometry', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const routed = await open(page, 'routed-link');
  const routedLink = page.getByRole('link', { name: 'Send a tip' });
  await expect(routedLink).toHaveAttribute('href', '/tip');
  // An in-app destination navigates in place: no target attribute at all.
  await expect(routedLink).not.toHaveAttribute('target', /.*/);
  const routedMetrics = await measure(routed);
  expect(routedMetrics.tag).toBe('a');
  expect(routedMetrics.slot.height).toBe(44);
});

test('an absolute link without the external flag stays in the same tab', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const sameTab = await open(page, 'offline-link-action');
  const sameTabLink = page.getByRole('link', { name: 'Tip on Bandcamp' });
  await expect(sameTabLink).toHaveAttribute('href', 'https://example.com/tip');
  await expect(sameTabLink).not.toHaveAttribute('target', /.*/);
  const metrics = await measure(sameTab);
  expect(metrics.tag).toBe('a');
  expect(metrics.slot.height).toBe(44);
});

test('an external link opts into a new tab with a safe rel', async ({
  page,
}) => {
  test.setTimeout(240_000);

  const external = await open(page, 'external-new-tab');
  const externalLink = page.getByRole('link', { name: 'Tip on Bandcamp' });
  await expect(externalLink).toHaveAttribute('href', 'https://example.com/tip');
  await expect(externalLink).toHaveAttribute('target', '_blank');
  await expect(externalLink).toHaveAttribute('rel', 'noopener noreferrer');
  const externalMetrics = await measure(external);
  expect(externalMetrics.tag).toBe('a');
  expect(externalMetrics.slot.height).toBe(44);
});
