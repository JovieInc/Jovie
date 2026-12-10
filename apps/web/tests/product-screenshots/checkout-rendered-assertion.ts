import { expect, type Locator, type Page } from '@playwright/test';
import { forbiddenShapeViolations } from '@/lib/billing/offer/claims';
import { PROOF_PENDING_TERMS } from '@/lib/claim/proof-terms';
import { assertOutcome } from '../../../../scripts/lib/outcome-verifier.mjs';

type CheckoutExpectation = {
  artist: string;
  handle: string;
  plan: string;
  price: string;
  lifecycle: 'live' | 'proof-pending';
  skipAction: string;
  primaryAboveFold?: boolean;
  paidAdditions?: readonly string[];
  separateFanSendsTerms?: string;
};

const placeholderCopy =
  /\b(?:your artist profile|artist name|lorem ipsum|placeholder|loading checkout)\b|@(?:username|handle)\b|jov\.ie\/(?:your[-_]?handle|yourname|username)\b/i;
const liveCopy =
  /\b(?:are live at|is (?:already )?live|stays live|now live|already live|publicly available)\b/i;
const pendingCopy =
  /\b(?:go(?:es)? live (?:once|after)|not (?:yet )?(?:public|live)|(?:still|remains) (?:private|unpublished)|use everything privately|once your profile is verified|pending verification)\b/i;

async function assertUnclippedText(locator: Locator) {
  const clipped = await locator.evaluate(element => {
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const clipping = /^(?:hidden|clip)$/;
    const scrolling = /^(?:auto|scroll)$/;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects());
      let checkX = true;
      let checkY = true;
      for (
        let ancestor = node.parentElement;
        ancestor && (checkX || checkY);
        ancestor = ancestor.parentElement
      ) {
        const style = getComputedStyle(ancestor);
        if (style.display === 'inline' || style.display === 'contents')
          continue;
        const bounds = ancestor.getBoundingClientRect();
        const left = bounds.left + ancestor.clientLeft;
        const top = bounds.top + ancestor.clientTop;
        const right = left + ancestor.clientWidth;
        const bottom = top + ancestor.clientHeight;
        if (
          rects.some(
            rect =>
              (checkX &&
                clipping.test(style.overflowX) &&
                (rect.left < left - 1 || rect.right > right + 1)) ||
              (checkY &&
                clipping.test(style.overflowY) &&
                (rect.top < top - 1 || rect.bottom > bottom + 1))
          )
        ) {
          return node.textContent.trim();
        }
        if (scrolling.test(style.overflowX)) checkX = false;
        if (scrolling.test(style.overflowY)) checkY = false;
      }
    }
    return null;
  });
  expect(clipped, 'Checkout has clipped text').toBeNull();
}

function focusTreatment(element: Element) {
  const style = getComputedStyle(element);
  const outline =
    style.outlineStyle === 'none' || style.outlineWidth === '0px'
      ? 'none'
      : style.outline;
  return `${outline}; ${style.boxShadow}`;
}

async function assertCheckoutKeyboard(page: Page, cta: Locator, skip: Locator) {
  await page.mouse.move(0, 0);
  const [primaryResting, skipResting] = await Promise.all([
    cta.evaluate(focusTreatment),
    skip.evaluate(focusTreatment),
  ]);
  for (let tab = 0; tab < 24; tab++) {
    await page.keyboard.press('Tab');
    if (
      (await cta.evaluate(element => element === document.activeElement)) ||
      (await skip.evaluate(element => element === document.activeElement))
    ) {
      break;
    }
  }
  await expect(
    cta,
    'Tab must reach the upgrade action before the free action'
  ).toBeFocused({
    timeout: 1_000,
  });
  await expect(
    cta,
    'Keyboard focus must be visible on the upgrade action'
  ).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => cta.evaluate(focusTreatment), {
      message: 'Keyboard focus indicator on the upgrade action',
      timeout: 1_000,
    })
    .not.toBe(primaryResting);

  await page.keyboard.press('Tab');
  await expect(skip, 'Tab must next reach the free action').toBeFocused({
    timeout: 1_000,
  });
  await expect(
    skip,
    'Keyboard focus must be visible on the free action'
  ).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() => skip.evaluate(focusTreatment), {
      message: 'Keyboard focus indicator on the free action',
      timeout: 1_000,
    })
    .not.toBe(skipResting);
  await skip.evaluate(element => element.blur());
}

export async function assertRenderedCheckout(
  page: Page,
  expected: CheckoutExpectation
) {
  const checkout = page.getByRole('main');
  const heading = checkout.getByRole('heading', {
    level: 1,
    name: `Upgrade To ${expected.plan}`,
    exact: true,
  });
  const artist = checkout.getByText(expected.artist, { exact: true });
  const handle = checkout.getByText(`@${expected.handle}`, { exact: true });
  await expect(heading).toBeInViewport({ ratio: 1 });
  await expect(
    artist,
    'Checkout must show the claimed artist name'
  ).toBeInViewport({ ratio: 1 });
  await expect(handle, 'Checkout must show the claimed handle').toBeInViewport({
    ratio: 1,
  });

  const copy = assertOutcome(await checkout.innerText(), {
    label: 'Rendered checkout',
  });
  expect(copy, 'Checkout must not contain placeholder copy').not.toMatch(
    placeholderCopy
  );
  const expectedLive = expected.lifecycle === 'live';
  expect(copy, 'Checkout must describe the expected profile state').toMatch(
    expectedLive ? liveCopy : pendingCopy
  );
  expect(
    copy,
    'Checkout must not describe a contradictory profile state'
  ).not.toMatch(expectedLive ? pendingCopy : liveCopy);
  if (expectedLive) {
    expect(copy).toContain(`jov.ie/${expected.handle}`);
  } else {
    await expect(
      checkout.getByText(PROOF_PENDING_TERMS, { exact: true })
    ).toBeVisible();
  }
  expect(
    forbiddenShapeViolations(
      expectedLive ? copy : copy.replace(PROOF_PENDING_TERMS, '')
    ),
    'Checkout contains a forbidden billing claim'
  ).toEqual([]);

  const requiredCopy = [
    heading,
    artist,
    handle,
    ...(await checkout.getByText(expectedLive ? liveCopy : pendingCopy).all()),
  ];
  if (expected.paidAdditions) {
    const offer = checkout.getByTestId('onboarding-checkout-offer-card');
    const benefits = offer.getByRole('listitem');
    await expect(
      benefits,
      'Checkout must list only canonical paid additions'
    ).toHaveText([...expected.paidAdditions]);
    requiredCopy.push(...(await benefits.all()));
  }
  if (expected.separateFanSendsTerms) {
    const terms = checkout.getByText(expected.separateFanSendsTerms, {
      exact: true,
    });
    await expect(
      terms,
      'Checkout must disclose separately metered fan sends'
    ).toBeVisible();
    requiredCopy.push(terms);
  }

  const primaryAction = `Upgrade to ${expected.plan}`;
  const cta = checkout.getByRole('button', {
    name: primaryAction,
    exact: true,
  });
  const price = checkout.getByText(expected.price, { exact: true });
  const skip = checkout.getByRole('button', {
    name: expected.skipAction,
    exact: true,
  });
  await expect(cta, 'Checkout upgrade action is missing').toBeVisible({
    timeout: 3_000,
  });
  await expect(cta, 'Checkout upgrade action is disabled').toBeEnabled();
  await expect(
    price,
    'Checkout price or billing interval is incorrect'
  ).toBeVisible({
    timeout: 3_000,
  });
  await expect(skip).toBeVisible();

  if (expected.primaryAboveFold) {
    await expect(
      cta,
      'Default checkout upgrade button must be fully in the initial viewport'
    ).toBeInViewport({ ratio: 1, timeout: 3_000 });
  }
  const initialCtaBounds = await cta.boundingBox();
  const viewport = page.viewportSize();
  if (!initialCtaBounds || !viewport) {
    throw new Error('Checkout CTA or viewport bounds are unavailable');
  }
  const delta = Math.ceil(
    initialCtaBounds.y + initialCtaBounds.height / 2 - viewport.height / 2
  );
  if (delta > 0) {
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.mouse.wheel(0, delta);
  }
  await expect(
    cta,
    'Upgrade button must be fully in view after user scroll'
  ).toBeInViewport({ ratio: 1, timeout: 3_000 });
  await expect(
    price,
    'Price must be fully visible with the upgrade button'
  ).toBeInViewport({ ratio: 1 });
  await expect(skip).toBeInViewport({ ratio: 1 });
  for (const locator of [...requiredCopy, price, cta, skip]) {
    await assertUnclippedText(locator);
  }
  await assertCheckoutKeyboard(page, cta, skip);
  await cta.click({ trial: true, timeout: 3_000 });
  await expect(cta).toBeInViewport({ ratio: 1 });
  const reachableCtaBounds = await cta.boundingBox();
  if (!reachableCtaBounds) {
    throw new Error('Reachable checkout CTA bounds are unavailable');
  }

  return {
    passed: true as const,
    keyboard: {
      passed: true as const,
      tabOrder: [primaryAction, expected.skipAction],
    },
    visibleActions: [primaryAction, expected.skipAction],
    viewport,
    initialCtaBounds,
    reachableCtaBounds,
  };
}
