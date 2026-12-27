import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PRODUCTION_AUTH_SMOKE_PATH = path.resolve(
  __dirname,
  '../../e2e/smoke-prod-auth.spec.ts'
);
// The edit-readback step's save calls live in its outcome helper.
const PROD_CERT_OUTCOMES_PATH = path.resolve(
  __dirname,
  '../../e2e/utils/prod-cert-outcomes.ts'
);
const PRODUCTION_AUTH_NAVIGATION_PATH = path.resolve(
  __dirname,
  '../../e2e/utils/production-auth-navigation.ts'
);

describe('production auth smoke session contract', () => {
  it('runs identities in order but retries only the failing identity', () => {
    const source = fs.readFileSync(PRODUCTION_AUTH_SMOKE_PATH, 'utf8');
    // Playwright serial mode replays successful tests on a later failure.
    expect(source).toContain("test.describe.configure({ mode: 'default' });");
    expect(source).not.toMatch(/describe\.serial|mode: 'serial'/);
    expect(source).toContain('storageState: { cookies: [], origins: [] }');
    expect(source).toContain(
      'await page.context().storageState({ path: performanceAuthStatePath })'
    );
  });

  it('uses one rendered sign-in for dashboard and tab assertions', () => {
    const source = fs.readFileSync(PRODUCTION_AUTH_SMOKE_PATH, 'utf8');
    const navigation = fs.readFileSync(PRODUCTION_AUTH_NAVIGATION_PATH, 'utf8');

    expect(source.match(/await signInViaRenderedFlow\(/gu)).toHaveLength(1);
    expect(source).not.toContain(
      "test('dashboard tab navigation works', async"
    );
    expect(source).toContain('const tabs = PRODUCTION_AUTH_DASHBOARD_TABS');
    expect(navigation).toContain('navigationPath: APP_ROUTES.RELEASES');
    // Claim step: the signed-in identity owns a profile that renders publicly.
    expect(source).toContain('/api/dashboard/profile');
    expect(source).toContain('must render publicly');
    expect(navigation).toContain('readyPath: APP_ROUTES.LIBRARY');
    expect(navigation).toContain("readyTestId: 'shell-releases-view'");
    expect(navigation).not.toContain("readyTestId: 'library-surface'");
    expect(navigation).toContain("readyQuery: { view: 'releases' }");
    expect(source).toContain('await waitForProductionNavigation(');
    expect(source.match(/await page.reload\(\{/gu)).toHaveLength(1);
    expect(source).toContain("'Rendered sign-in reload'");
    expect(source).toContain('await waitForProductionDashboardContent(');
    expect(
      source.match(/await verifyProductionIosOAuthTokenFlow\(/gu)
    ).toHaveLength(1);
    expect(source).toContain('createNativeLikeOAuthRequest');
    expect(source).toContain('playwrightRequest.newContext');
    expect(source).toContain('x-vercel-protection-bypass');
    expect(source).toContain('error_description');
    expect(source).toContain('sessionRequest.get(authorizeUrl.href');
    expect(source).toContain("grant_type: 'authorization_code'");
    expect(source).toContain("grant_type: 'refresh_token'");
    expect(source.match(/token_type_hint: 'refresh_token'/g)).toHaveLength(1);
    expect(source).not.toContain('issuedTokens');
    expect(source).not.toContain('token_type_hint: hint');
    expect(source).toContain(
      'Revoked iOS OAuth token family should reject userinfo'
    );
    expect(source.match(/headers: \{ origin: expectedOrigin \}/g)).toHaveLength(
      3
    );
    expect(source).toContain('/api/auth/oauth2/userinfo');
    expect(source).toContain('/api/auth/oauth2/revoke');
    expect(source).toContain('recordPlaywrightSensitiveValues(');
    const tabNavigation = source.split('const tabs = ')[1];
    expect(tabNavigation).toBeDefined();
    expect(tabNavigation).not.toContain('.isVisible({ timeout:');
  });

  it('uses the canonical role-aware returning composer while requiring visibility and editability', () => {
    const source = fs.readFileSync(PRODUCTION_AUTH_SMOKE_PATH, 'utf8');
    expect(source).toContain(
      'const returningChatComposer = chatComposerInputLocator(page);'
    );
    expect(source).toMatch(/expect\(returningChatComposer\)\s*\.toBeVisible\(/);
    expect(source).toContain('expect(returningChatComposer).toBeEditable()');
    expect(source).toContain('productionNavigationLocation(page.url())');
  });

  it('lets the dedicated chat OTP own navigation to Chat', () => {
    const source = fs.readFileSync(PRODUCTION_AUTH_SMOKE_PATH, 'utf8');
    const chatCert = source
      .slice(source.indexOf("test('chat cert:"))
      .split('const telemetry = createSurfaceTelemetry(page);')[0];

    expect(chatCert).toContain(
      'buildProtectedAuthRedirectUrl(APP_ROUTES.SIGNIN, APP_ROUTES.CHAT)'
    );
    expect(chatCert).toContain('await chatCodeInput.fill(chatHealthCode);');
    expect(chatCert.match(/page\.goto\(/gu)).toHaveLength(1);
  });

  it('sends the profile save route contract for the edit-readback step', () => {
    expect(fs.readFileSync(PRODUCTION_AUTH_SMOKE_PATH, 'utf8')).toContain(
      'saveBioAndReadBack('
    );
    const source = fs.readFileSync(PROD_CERT_OUTCOMES_PATH, 'utf8');

    // PUT /api/dashboard/profile requires { profileId, updates } and rejects
    // a bare field payload 400 before any write (2026-10-30 promote freeze:
    // the JOV-9625 edit-readback step shipped a bare { bio } PUT).
    expect(source).toContain('data: { profileId, updates: { bio: marker } }');
    expect(source).toContain(
      'data: { profileId, updates: { bio: originalBio } }'
    );
    expect(source).not.toContain('data: { bio: marker }');
    expect(source).not.toContain('data: { bio: originalBio }');
    expect(source).toContain(
      'Profile edit save requires the claimed profile id'
    );
  });
});
