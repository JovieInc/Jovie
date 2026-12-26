import { expect, type Page } from '@playwright/test';
import type Stripe from 'stripe';
import { readReceipt } from './golden-path-billing-events';
import { checkoutOrigin } from './hosted-checkout-emulator';

export async function provePortal(
  returningPage: Page,
  stripeClient: Stripe,
  customerId: string
) {
  const portalCreatedAfter = Math.floor(Date.now() / 1000) - 60;
  const portalResponse = await returningPage.request.post('/api/stripe/portal');
  expect(portalResponse.ok()).toBeTruthy();
  expect(
    portalResponse
      .headers()
      ['cache-control']?.split(',')
      .map(directive => directive.trim().toLowerCase())
  ).toContain('no-store');
  const portalBody = (await portalResponse.json()) as {
    sessionId: string;
    url: string;
  };
  expect(new URL(portalBody.url).origin).toBe(
    checkoutOrigin() ?? 'https://billing.stripe.com'
  );
  expect(
    typeof portalBody.sessionId === 'string' && portalBody.sessionId.length > 0
  ).toBe(true);
  const expectedPortalReturnUrl = `${process.env.BASE_URL ?? 'http://localhost:3250'}/app`;
  if (checkoutOrigin()) {
    expect(await readReceipt('/portal/' + portalBody.sessionId)).toMatchObject({
      id: portalBody.sessionId,
      object: 'billing_portal.session',
      customer: customerId,
      return_url: expectedPortalReturnUrl,
      url: portalBody.url,
      livemode: false,
    });
    return;
  }
  let portalProof: {
    customerMatches: boolean;
    returnUrlMatches: boolean;
    urlMatches: boolean;
    eventIsTestMode: boolean;
    sessionIsTestMode: boolean;
  } | null = null;
  const portalEvidenceDeadline = Date.now() + 30_000;
  // Read the original portal creation event without logging bearer URLs.
  await expect
    .poll(
      async () => {
        let startingAfter: string | undefined;
        for (let batch = 0; batch < 3; batch++) {
          const remaining = portalEvidenceDeadline - Date.now();
          if (remaining <= 0)
            throw new Error('Portal creation evidence lookup deadline elapsed');
          const events = await stripeClient.events.list(
            {
              type: 'billing_portal.session.created',
              created: { gte: portalCreatedAfter },
              limit: 100,
              ...(startingAfter ? { starting_after: startingAfter } : {}),
            },
            { timeout: Math.min(5000, remaining), maxNetworkRetries: 0 }
          );
          const event = events.data.find(
            (candidate): candidate is Stripe.BillingPortalSessionCreatedEvent =>
              candidate.type === 'billing_portal.session.created' &&
              candidate.data.object.object === 'billing_portal.session' &&
              candidate.data.object.id === portalBody.sessionId
          );
          if (event) {
            const session = event.data.object;
            portalProof = {
              customerMatches: session.customer === customerId,
              returnUrlMatches: session.return_url === expectedPortalReturnUrl,
              urlMatches: session.url === portalBody.url,
              eventIsTestMode: event.livemode === false,
              sessionIsTestMode: session.livemode === false,
            };
            return true;
          }
          if (!events.has_more) return false;
          startingAfter = events.data.at(-1)?.id;
          if (!startingAfter || batch === 2) {
            throw new Error(
              'Portal creation evidence truncated after bounded event lookup'
            );
          }
        }
        return false;
      },
      {
        message: 'Original test-mode portal creation evidence is required',
        timeout: 30_000,
        intervals: [500, 1000, 2000],
      }
    )
    .toBe(true);
  expect(portalProof).toEqual({
    customerMatches: true,
    returnUrlMatches: true,
    urlMatches: true,
    eventIsTestMode: true,
    sessionIsTestMode: true,
  });
}
