export const BILLING_SUCCESS_CAPTURE_ROUTE = '/billing/success';

const SESSION_ID = 'cs_test_visual_billing';
const CHAT_THREAD_ID = 'e2346d43-612a-4adc-8771-8bff98aa33c4';

export async function installBillingSuccessCapture(page, url) {
  url.searchParams.set('session_id', SESSION_ID);

  // Supply only the billing reads. The real route renders the receipt and
  // derives the continuation link from the session response.
  await page.route('**/api/billing/status', request =>
    request.fulfill({ json: { isPro: true, plan: 'pro' } })
  );
  await page.route(
    `**/api/billing/checkout-session?session_id=${SESSION_ID}`,
    request =>
      request.fulfill({
        json: {
          status: 'confirmed',
          paymentStatus: 'paid',
          plan: 'pro',
          needsProfile: false,
          proofPending: false,
          profileShareUrl: null,
          returnChatThreadId: CHAT_THREAD_ID,
        },
      })
  );
}

export async function assertBillingSuccessCapture(page, timeout) {
  const receipt = page.getByTestId('checkout-success-paid');
  await receipt.waitFor({ state: 'visible', timeout });
  const returnLink = receipt.getByRole('link', {
    name: 'Return to your conversation',
    exact: true,
  });
  await returnLink.waitFor({ state: 'visible', timeout });
  if (
    (await returnLink.getAttribute('href')) !== `/app/chat/${CHAT_THREAD_ID}`
  ) {
    throw new Error('Billing receipt did not link to the saved conversation.');
  }
}
