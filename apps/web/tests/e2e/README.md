# E2E Tests

This directory contains Playwright end-to-end coverage for the Jovie web app.

## Local sign-up, checkout and chat

From a prepared checkout with Docker running, use `pnpm dev:emulate`.
The first run pulls `postgres:17` if needed. Each run has independent loopback
ports, a fresh database and its own inbox. Use the printed addresses.

1. Open the sign-up link in a fresh browser context. Enter a new address such
   as `artist@local.jovie.dev`. Avoid reserved domains like `.test` and the deterministic `+e2e` suffix.
2. Open the printed Resend `/inbox` in another tab, select the latest message
   and enter its code in the original tab. Complete Better Auth onboarding.
3. Choose Pro and complete the local Stripe checkout. Confirm the account
   shows Pro after returning to the app. Send a message in chat and check
   for a reply from the AI stand-in.
4. Visit the printed test artist URL to inspect a seeded profile. Ctrl-C
   shuts down the app, services and database.

## Running E2E Tests

Run these commands from the repo root. Secret-bound local flows should use the pinned root wrappers.

```bash
# Full E2E suite
pnpm run test:web:e2e

# Headed mode
pnpm exec vercel env run --environment=development -- pnpm --filter @jovie/web run test:e2e -- --headed

# Single spec
pnpm exec vercel env run --environment=development -- pnpm --filter @jovie/web run test:e2e tests/e2e/auth.spec.ts

# Playwright UI
pnpm exec vercel env run --environment=development -- pnpm --filter @jovie/web run test:e2e:ui
```

## Auth Test Model

Better Auth manages the session. Signed-in dashboard and billing specs can
reuse the storage state from [auth.setup.ts](./auth.setup.ts). For public
`/signin` and `/signup` coverage, start with empty storage state as in
[auth.spec.ts](./auth.spec.ts). A valid session redirects away from those pages.

Check the rendered form, code submission, redirect and resulting session.
Keep deployed smoke tests on their real credentials and delivery paths.

## Debugging

```bash
# Debug one spec
PWDEBUG=1 pnpm exec vercel env run --environment=development -- pnpm --filter @jovie/web run test:e2e tests/e2e/auth.spec.ts

# Open the Playwright report
pnpm exec playwright show-report
```

When auth tests fail:

- check the app origin and the matching local inbox for email-code failures
- check `tests/e2e/auth.setup.ts` first
- confirm whether the failing spec should be signed in or signed out
- remember that `/signin` and `/signup` will redirect when a valid session is already present

## Manual Browser QA With Playwright

### Signed-out auth pages

No cookie import is needed. Open `/signin` or `/signup` with Playwright. Do not use `/browse`.

Recommended checks:

- `/signin`
- `/signin?email=test@example.com`
- `/signup`
- `/signup?oauth_error=account_exists&redirect_url=%2Fonboarding`

### Signed-in app QA

Local signed-in QA should use the dev auth bootstrap route, not manual cookie import.

Recommended flow:

1. Start the local auth-bypass server from the repo root:
   `pnpm run dev:web:browse`
2. In Playwright, open:
   `/api/dev/test-auth/enter?persona=creator&redirect=/app/dashboard/earnings`
3. Use `persona=admin` only for admin flows:
   `/api/dev/test-auth/enter?persona=admin&redirect=/app/admin`
4. Verify `/app`, `/onboarding`, or other authenticated routes from that authenticated session.

For non-loopback hosts, `scripts/browse-auth.ts` is a Playwright cookie helper.

## Visual And Full-Suite Notes

- Public auth pages can still be covered by broader smoke or visual suites.
- Snapshot updates should only happen after intentional UI changes.
- Prefer behavior assertions over DOM-shape assertions for Better Auth forms.
