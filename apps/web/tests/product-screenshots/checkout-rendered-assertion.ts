import { expect, type Page } from '@playwright/test';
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

export async function assertRenderedCheckout(
  page: Page,
  expected: CheckoutExpectation
) {
  const checkout = page.getByRole('main');
  await expect(
    checkout.getByRole('heading', {
      level: 1,
      name: `Upgrade To ${expected.plan}`,
      exact: true,
    })
  ).toBeInViewport({ ratio: 1 });
  await expect(
    checkout.getByText(expected.artist, { exact: true }),
    'Checkout must show the claimed artist name'
  ).toBeInViewport({ ratio: 1 });
  await expect(
    checkout.getByText(`@${expected.handle}`, { exact: true }),
    'Checkout must show the claimed handle'
  ).toBeInViewport({ ratio: 1 });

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
  }
  if (expected.paidAdditions) {
    const offer = checkout.getByTestId('onboarding-checkout-offer-card');
    const benefits = offer.getByRole('listitem');
    await expect(
      benefits,
      'Checkout must list only canonical paid additions'
    ).toHaveText([...expected.paidAdditions]);
  }
  if (expected.separateFanSendsTerms) {
    await expect(
      checkout.getByText(expected.separateFanSendsTerms, { exact: true }),
      'Checkout must disclose separately metered fan sends'
    ).toBeVisible();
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
  await expect(cta).toBeVisible();
  await expect(price).toBeVisible();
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
  await cta.click({ trial: true, timeout: 3_000 });
  await expect(cta).toBeInViewport({ ratio: 1 });
  const reachableCtaBounds = await cta.boundingBox();
  if (!reachableCtaBounds) {
    throw new Error('Reachable checkout CTA bounds are unavailable');
  }

  return {
    passed: true as const,
    visibleActions: [primaryAction, expected.skipAction],
    viewport,
    initialCtaBounds,
    reachableCtaBounds,
  };
}
