import {
  expect,
  type Page,
  type Response,
  type TestInfo,
} from '@playwright/test';

const verificationCheckOffReason =
  'The server page says the Cloudflare check is off (requiresTurnstile false). Only ONBOARDING_SYSTEM1_ENGINE=off turns that check on; unset is the guided page.';

const delayedGuidanceSkipReason = `${verificationCheckOffReason} Delayed verification guidance needs that widget.`;

const failOpenSkipReason = `${verificationCheckOffReason} Fail-open of the interactive check needs that widget. Composer visibility, one submit, and reload stay covered by the tests that do not need the check.`;

export function readRequiresTurnstileFromHtml(html: string): boolean {
  const matches = [
    ...html.matchAll(
      /(?:^|[^A-Za-z0-9_])requiresTurnstile\\?":\s*(true|false)\b/g
    ),
  ].map(match => match[1]);
  const values = new Set(matches);
  if (values.size !== 1) {
    throw new Error(
      `Cannot tell whether the verification check is on from the server HTML (found ${matches.length} requiresTurnstile boolean${matches.length === 1 ? '' : 's'}: ${[...values].join(', ') || 'none'})`
    );
  }
  return values.has('true');
}

export async function gotoAndReadRequiresTurnstile(
  page: Page,
  url: string
): Promise<boolean> {
  const chunks: string[] = [];
  const pending: Array<Promise<void>> = [];
  const onResponse = (response: Response) => {
    const type = response.request().resourceType();
    if (type !== 'document' && type !== 'fetch' && type !== 'xhr') return;
    pending.push(
      response
        .text()
        .then(text => {
          if (text.includes('requiresTurnstile')) chunks.push(text);
        })
        .catch(() => undefined)
    );
  };
  page.on('response', onResponse);
  try {
    await page.goto(url);
    await Promise.all(pending);
  } finally {
    page.off('response', onResponse);
  }
  if (!chunks.some(chunk => chunk.includes('requiresTurnstile'))) {
    const content = await page.content();
    if (content.includes('requiresTurnstile')) chunks.push(content);
  }
  const html = chunks.join('\n');
  if (!html.trim()) {
    throw new Error(
      'Cannot tell whether the verification check is on: the server document was empty'
    );
  }
  return readRequiresTurnstileFromHtml(html);
}

async function openStartUnlessVerificationCheck(
  page: Page,
  testInfo: TestInfo,
  url: string,
  reason: string
): Promise<void> {
  const requiresTurnstile = await gotoAndReadRequiresTurnstile(page, url);
  if (!requiresTurnstile) testInfo.skip(true, reason);
}

export function openStartUnlessDelayedGuidanceCheck(
  page: Page,
  testInfo: TestInfo,
  url: string
): Promise<void> {
  return openStartUnlessVerificationCheck(
    page,
    testInfo,
    url,
    delayedGuidanceSkipReason
  );
}

export function openStartUnlessFailOpenCheck(
  page: Page,
  testInfo: TestInfo,
  url: string
): Promise<void> {
  return openStartUnlessVerificationCheck(
    page,
    testInfo,
    url,
    failOpenSkipReason
  );
}

export async function expectUnreadableVerificationCheck(
  page: Page,
  url: string
): Promise<void> {
  await page.route('**/start*', async route => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body><h1>no mode</h1></body></html>',
    });
  });
  await expect(gotoAndReadRequiresTurnstile(page, url)).rejects.toThrow(
    /Cannot tell whether the verification check is on/
  );
  expect(() =>
    readRequiresTurnstileFromHtml(
      '"requiresTurnstile":true,"requiresTurnstile":false'
    )
  ).toThrow(/Cannot tell whether the verification check is on/);
}

export async function installControlledVerification(page: Page) {
  // Exercise actual verification, rather than CI's synthetic-principal
  // short circuit. This fixture opts OUT of the HTML automation bypass;
  // it grants no app auth/access and intercepts only the provider script.
  await page.addInitScript(() => {
    const requireVerification = () => {
      if (document.documentElement?.dataset.e2eMode === '1') {
        document.documentElement.dataset.e2eMode = '0';
      }
    };
    new MutationObserver(requireVerification).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-e2e-mode'],
    });
    requireVerification();
  });
  await page.route(
    'https://challenges.cloudflare.com/turnstile/v0/api.js*',
    route =>
      route.fulfill({
        contentType: 'application/javascript',
        body: `window.turnstile = {
      render(target, options) {
        window.__claimProviderFixture = {
          interact() {
            const action = document.createElement('button');
            action.textContent = 'Verify fixture';
            action.style.cssText = 'width:180px;height:44px';
            target.replaceChildren(action);
            options['before-interactive-callback']();
          },
          fail() { options['error-callback']('controlled-fixture'); }
        };
        return 'claim-provider-fixture';
      }, remove() {}, reset() {}
    };`,
      })
  );
}
