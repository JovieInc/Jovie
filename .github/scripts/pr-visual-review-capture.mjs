#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { assertAuthCapture } from './pr-visual-auth-capture.mjs';
import { installAccountCapture } from './pr-visual-capture-account.mjs';
import {
  assertBillingSuccessCapture,
  BILLING_SUCCESS_CAPTURE_ROUTE,
  installBillingSuccessCapture,
} from './pr-visual-capture-billing-success.mjs';
import { runFooterInteractionProof } from './pr-visual-capture-footer.mjs';
import { prepareLaunchCapture } from './pr-visual-capture-launch.mjs';
import {
  assertCaptureResponse,
  assertCaptureSurface,
  isExpectedNotFoundConsoleError,
  isNotFoundCaptureRoute,
} from './pr-visual-capture-not-found.mjs';
import {
  installOnboardingCapture,
  ONBOARDING_CHECKOUT_CAPTURE_ROUTE,
} from './pr-visual-capture-onboarding.mjs';
import { assertSharedViewCapture } from './pr-visual-capture-shared-view.mjs';
import {
  assertAuthenticatedShell,
  waitForAuthenticatedShell,
} from './pr-visual-capture-shell.mjs';
import {
  NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE,
  ONBOARDING_ENTRY_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';
import { preparePeopleCapture } from './pr-visual-people-capture.mjs';
import {
  blockingCaptureRuntimeFailures,
  buildCaptureArtifactPaths,
  CRITICAL_JOURNEY_CAPTURE_SCHEMA,
  MAX_CAPTURE_WORKERS,
  prepareContactsCapture,
  prepareLinksCapture,
  resolveCaptureJourneyId,
  resolveCaptureWorkerCount,
  runCapturePool,
  sanitizeCaptureText,
  summarizeScriptedCaptures,
  validateCaptureManifest,
} from './pr-visual-review.mjs';
import {
  measureShellGeometry,
  writeShellGeometry,
} from './pr-visual-shell-geometry.mjs';
import { runShellGeometryGate } from './pr-visual-shell-geometry-gate.mjs';
import {
  assertCapturedStory,
  captureStoryId,
  startCaptureStorybook,
  watchCaptureStory,
} from './pr-visual-story-capture.mjs';

const baseUrl = process.env.BASE_URL ?? 'http://127.0.0.1:3100';
const routes = JSON.parse(process.env.PR_VISUAL_ROUTES ?? '[]');
const outDir = process.env.PR_VISUAL_OUT ?? 'pr-visual-artifacts';
const isExactSha = value =>
  typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
const exactHead = (() => {
  if (isExactSha(process.env.PR_VISUAL_HEAD_SHA)) {
    return process.env.PR_VISUAL_HEAD_SHA;
  }
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath) {
    try {
      const event = JSON.parse(readFileSync(eventPath, 'utf8'));
      const pullRequestHead = event?.pull_request?.head?.sha;
      if (isExactSha(pullRequestHead)) return pullRequestHead;
    } catch {}
  }

  return isExactSha(process.env.GITHUB_SHA) ? process.env.GITHUB_SHA : null;
})();
const viewports = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
const CAPTURE_TIMEOUT_MS = 45_000;
const CIRCUIT_BREAKER_FAILURES = 2;
if (!Array.isArray(routes) || routes.length === 0)
  throw new Error('No routes supplied');
if (!exactHead)
  throw new Error('Critical-journey capture requires an exact source SHA');

function sanitizeRuntimeFailures(failures) {
  return failures.map(failure => ({
    ...failure,
    ...(failure.message
      ? { message: sanitizeCaptureText(failure.message) }
      : {}),
    ...(failure.url
      ? {
          url: (() => {
            try {
              const parsed = new URL(failure.url);
              return `${parsed.origin}${parsed.pathname}`;
            } catch {
              return '[invalid-url]';
            }
          })(),
        }
      : {}),
  }));
}

await mkdir(outDir, { recursive: true });
const workers = resolveCaptureWorkerCount(process.env.PR_VISUAL_WORKERS);
const browser = await chromium.launch({ headless: true });
const browserVersion = browser.version();
const targets = routes.flatMap(route =>
  Object.entries(viewports).map(([viewportName, viewport]) => ({
    route,
    viewportName,
    viewport,
  }))
);
let failureCount = 0;
let captures;
let storybook;
try {
  storybook = await startCaptureStorybook(routes);
  if (storybook) {
    const warmup = await browser.newPage();
    try {
      await warmup.goto(`${storybook.origin}/iframe.html`, {
        timeout: 180_000,
      });
      await warmup.waitForFunction(
        () => globalThis.__STORYBOOK_PREVIEW__,
        null,
        {
          timeout: 180_000,
        }
      );
    } finally {
      await warmup.close();
    }
  }
  captures = await runCapturePool(targets, workers, async (target, index) => {
    const { route, viewportName, viewport } = target;
    const sessionId = `context-${String(index + 1).padStart(2, '0')}`;
    const { artifactPath, outputPath } = buildCaptureArtifactPaths({
      outDir,
      route,
      viewportName,
    });
    const tracePath = artifactPath.replace(/\.png$/, '.trace.zip');
    const journeyId = resolveCaptureJourneyId(route);
    const storyId = captureStoryId(route);
    const actions = [];
    const runtimeFailures = [];
    const observed = {
      coverage: 'missing',
      finalUrl: '',
      title: '',
      statusCode: null,
      text: '',
      runtimeFailures,
    };
    const result = {
      route,
      journeyId,
      viewport: viewportName,
      path: artifactPath,
      status: 'blocked',
      lane: 'scripted',
      sessionId,
      assertion: {
        id: `route-render:${journeyId ?? artifactPath.replace(/\.png$/, '')}`,
        preserved: true,
        expectedOutcome:
          'Requested route renders its intended state without a redirect, error shell, or blocking runtime failure.',
      },
      actions,
      observed,
      evidence: { screenshot: artifactPath, trace: null },
    };

    if (failureCount >= CIRCUIT_BREAKER_FAILURES) {
      result.error = `Circuit breaker opened after ${failureCount} scripted capture failures.`;
      return result;
    }

    let context = null;
    let page = null;
    let tracingStarted = false;
    let failureRecorded = false;
    try {
      context = await browser.newContext({
        viewport,
        colorScheme: 'dark',
        deviceScaleFactor: 1,
        serviceWorkers: 'block',
      });
      actions.push('create-isolated-browser-context');
      await context.tracing.start({
        screenshots: true,
        snapshots: true,
        sources: false,
      });
      tracingStarted = true;
      page = await context.newPage();
      await installAccountCapture(page, route, baseUrl);
      await installOnboardingCapture(page, route);
      if (storyId) await watchCaptureStory(page, storyId);
      page.on('console', message => {
        if (
          message.type() === 'error' &&
          !isExpectedNotFoundConsoleError(
            route,
            message.text(),
            message.location()?.url,
            baseUrl
          )
        )
          runtimeFailures.push({
            type: 'console-error',
            message: message.text(),
          });
      });
      page.on('pageerror', error =>
        runtimeFailures.push({ type: 'page-error', message: error.message })
      );
      page.on('response', response => {
        if (response.status() >= 500)
          runtimeFailures.push({
            type: 'http-5xx',
            status: response.status(),
            url: response.url(),
          });
      });
      const expected = new URL(route, storyId ? storybook.origin : baseUrl);
      const isBillingSuccess = route === BILLING_SUCCESS_CAPTURE_ROUTE;
      if (isBillingSuccess) await installBillingSuccessCapture(page, expected);
      const url = expected.toString();
      const requiresFixtureAuth =
        isBillingSuccess ||
        route.startsWith('/app/') ||
        route === ONBOARDING_CHECKOUT_CAPTURE_ROUTE;
      if (requiresFixtureAuth) {
        actions.push('bootstrap-creator-ready-session');
        const authEntryUrl = new URL(
          `/api/dev/test-auth/enter?persona=creator-ready&redirect=${encodeURIComponent(route)}`,
          baseUrl
        );
        const authResponse = await context.request.get(
          authEntryUrl.toString(),
          { maxRedirects: 0, timeout: CAPTURE_TIMEOUT_MS }
        );
        if (authResponse.status() !== 303)
          throw new Error(
            `Test-auth returned HTTP ${authResponse.status()}; expected HTTP 303.`
          );
        const location = authResponse.headers().location;
        if (!location)
          throw new Error('Test-auth 303 did not include a redirect location.');
        const destination = new URL(location, baseUrl);
        if (destination.origin !== expected.origin)
          throw new Error('Test-auth redirected outside capture origin.');
        if (destination.pathname !== expected.pathname)
          throw new Error(
            `Test-auth redirect target ${destination.pathname} did not match requested route ${expected.pathname}.`
          );
      }
      actions.push(`navigate:${route}`);
      const publicWaitUntil = storyId ? 'domcontentloaded' : 'networkidle';
      const response = await page.goto(url, {
        waitUntil: requiresFixtureAuth ? 'domcontentloaded' : publicWaitUntil,
        timeout: CAPTURE_TIMEOUT_MS,
      });
      observed.statusCode = response?.status() ?? null;
      assertCaptureResponse(route, response);
      observed.finalUrl = page.url();
      observed.title = await page.title();
      if (isBillingSuccess) {
        await assertBillingSuccessCapture(page, CAPTURE_TIMEOUT_MS);
        observed.requiredState = 'billing-confirmed-chat-return';
        actions.push('assert-confirmed-billing-chat-return');
        result.assertion.expectedOutcome =
          'A confirmed billing receipt renders the return link to the saved conversation.';
      }
      if (storyId) {
        await assertCapturedStory(page, storyId, CAPTURE_TIMEOUT_MS);
        if (page.url() !== url)
          throw new Error(`Story capture redirected to ${page.url()}`);
        observed.storyId = storyId;
        actions.push('assert-story-rendered');
        result.assertion.expectedOutcome = `Storybook renders ${storyId} without errors.`;
      }
      if (requiresFixtureAuth) {
        const final = new URL(observed.finalUrl);
        if (
          final.origin !== expected.origin ||
          final.pathname !== expected.pathname
        )
          throw new Error(
            `Test-auth handoff ended at ${observed.finalUrl}, expected ${expected.toString()}.`
          );
      }
      if (route === ONBOARDING_ENTRY_CAPTURE_ROUTE) {
        actions.push('assert-onboarding-entry-and-composer');
        if (observed.finalUrl !== url)
          throw new Error(
            `Onboarding entry redirected to ${observed.finalUrl}.`
          );
        const chat = page.getByTestId('onboarding-chat');
        await chat.getByTestId('onboarding-empty-intro').waitFor({
          state: 'visible',
          timeout: CAPTURE_TIMEOUT_MS,
        });
        await chat
          .getByRole('textbox', { name: 'Chat Message Input' })
          .waitFor({
            state: 'visible',
            timeout: CAPTURE_TIMEOUT_MS,
          });
        result.assertion.expectedOutcome =
          'The signup chat intro and composer render on /start.';
      }
      if (route === NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE) {
        actions.push('assert-native-sign-in-fallback');
        await page
          .getByRole('heading', { name: 'Sign-in did not complete' })
          .waitFor({ state: 'visible', timeout: CAPTURE_TIMEOUT_MS });
        result.assertion.expectedOutcome =
          'The native completion page shows sign-in recovery when opened without the Mac bridge.';
      }
      await assertAuthCapture(page, route, CAPTURE_TIMEOUT_MS, actions, result);
      await waitForAuthenticatedShell(page, route);
      await assertSharedViewCapture(page, route, CAPTURE_TIMEOUT_MS);
      if (route === '/app/contacts') {
        observed.requiredState = 'contacts-selected-detail';
        actions.push('await-populated-contacts-and-select-detail');
        Object.assign(observed, await prepareContactsCapture(page));
        result.assertion.expectedOutcome =
          'Populated Contacts table and selected contact detail rail render together.';
      }
      if (route === '/app/links') {
        observed.requiredState = 'links-inspector-tabs';
        actions.push('await-populated-links-and-open-inspector');
        Object.assign(observed, await prepareLinksCapture(page));
        result.assertion.expectedOutcome =
          'Populated Links table and selected link inspector tabs (Page / Destinations / Where To Share) render together.';
      }
      const launchState = await prepareLaunchCapture(page, route);
      if (launchState) {
        actions.push('assert-populated-launch-presentation');
        Object.assign(observed, launchState, {
          requiredState: launchState.state,
        });
        result.assertion.expectedOutcome = `Actual source presentation: ${launchState.state}. No mutation or runtime execution is certified.`;
      }
      const peopleState = await preparePeopleCapture(page, route, {
        viewport: viewportName,
        timeout: CAPTURE_TIMEOUT_MS,
      });
      if (peopleState) {
        actions.push('assert-primary-people-presentation');
        Object.assign(observed, peopleState, {
          requiredState: peopleState.state,
        });
        result.assertion.expectedOutcome =
          'Actual populated or loading people rows render at 44px on desktop; Audience mobile retains its card presentation.';
      }
      const pageText = (await page.locator('body').innerText()).trim();
      observed.text = sanitizeCaptureText(pageText);
      actions.push('assert-original-route-outcome');
      if (!storyId) await assertCaptureSurface(page, route, pageText);
      if (isNotFoundCaptureRoute(route))
        result.assertion.expectedOutcome =
          'An unknown path renders the not-found page with HTTP 404.';
      await assertAuthenticatedShell(page, route);
      if (
        route.startsWith('/app/') &&
        /Welcome back|Continue with Google/.test(pageText)
      )
        throw new Error('Captured app route rendered sign-in shell');
      const blockingFailures = blockingCaptureRuntimeFailures(runtimeFailures, {
        route,
        baseUrl,
      });
      if (blockingFailures.length > 0)
        throw new Error(
          `Captured route emitted runtime failures: ${JSON.stringify(sanitizeRuntimeFailures(blockingFailures))}`
        );
      if (route.startsWith('/app/')) {
        result.shellGeometry = await measureShellGeometry(page);
      }
      actions.push('capture-screenshot');
      await page.screenshot({ path: outputPath, fullPage: true });
      result.status = 'captured';
      observed.coverage = 'captured';
    } catch (error) {
      result.status = 'failed';
      result.error = sanitizeCaptureText(error?.message ?? error);
      failureCount += 1;
      failureRecorded = true;
      console.error(`Capture failed ${route} ${viewportName}: ${result.error}`);
      await page
        ?.screenshot({ path: outputPath, fullPage: true })
        .catch(() => undefined);
    } finally {
      observed.finalUrl ||= page?.url() ?? '';
      observed.title ||= (await page?.title().catch(() => '')) ?? '';
      observed.runtimeFailures = sanitizeRuntimeFailures(runtimeFailures);
      if (context && tracingStarted) {
        try {
          await context.tracing.stop({ path: join(outDir, tracePath) });
          result.evidence.trace = tracePath;
        } catch (error) {
          result.status = 'failed';
          result.error = `Trace capture failed: ${sanitizeCaptureText(error?.message ?? error)}`;
        }
      }
      try {
        await context?.close();
      } catch (error) {
        result.status = 'failed';
        result.error = `Browser context cleanup failed: ${sanitizeCaptureText(error?.message ?? error)}`;
      }
      if (result.status === 'failed' && !failureRecorded) failureCount += 1;
    }
    return result;
  });
} finally {
  storybook?.stop();
  await browser.close();
}
await writeShellGeometry({
  outDir,
  exactHead,
  browserVersion,
  viewports,
  captures,
});
// JOV-16595: the rendered shell geometry is ratchet-enforced, not report-only.
// New drift fails this capture step, and the JOV-5459 fail-closed evidence
// gate turns that into a failed PR Visual Review lane.
const geometryGate = runShellGeometryGate({
  reportPath: join(outDir, 'shell-geometry.json'),
});
for (const notice of geometryGate.notices)
  console.error(`::warning::Shell geometry (JOV-16595): ${notice}`);
if (!geometryGate.ok) {
  console.error(
    `::error::Rendered shell geometry drifts beyond the JOV-16595 baseline: ${geometryGate.failures.join('; ')}. Fix the shell primitive (never per page, ASR-058), or lock relief with 'node .github/scripts/pr-visual-shell-geometry-gate.mjs --update --allow-raise "<justification>"'.`
  );
  process.exitCode = 1;
} else {
  console.log('Shell geometry ratchet holds (JOV-16595).');
}
const summary = summarizeScriptedCaptures(captures);
const evidenceManifest = {
  schema: CRITICAL_JOURNEY_CAPTURE_SCHEMA,
  sourceSha: exactHead,
  scope: {
    kind: 'risk-selected-subset',
    fullInventoryCoverage: false,
  },
  artifact: {
    kind: 'exact-source-head-local-production-build',
    revision: exactHead,
    baseUrl,
  },
  configuration: {
    authMode: 'secretless-synthetic',
    retries: 0,
    timeoutMs: CAPTURE_TIMEOUT_MS,
    stepLimit: 6,
    spendLimitUsd: 0,
    circuitBreakerFailures: CIRCUIT_BREAKER_FAILURES,
  },
  fixture: {
    revision: exactHead,
    mutable: false,
    isolation: 'per-browser-context',
  },
  browser: { name: 'chromium', version: browserVersion, viewports },
  workerCeiling: MAX_CAPTURE_WORKERS,
  workers,
  summary,
  exploratory: { status: 'not-run', findings: [] },
  semanticReview: { status: 'not-run', observations: [] },
  routes,
  viewports,
  captures,
};
await writeFile(
  join(outDir, 'manifest.json'),
  JSON.stringify(evidenceManifest, null, 2)
);
const validation = validateCaptureManifest(evidenceManifest, {
  routes,
  viewportNames: Object.keys(viewports),
});
const validationFailures = validation.failures;
if (validationFailures.length > 0) {
  await writeFile(
    join(outDir, 'capture-validation.json'),
    JSON.stringify({ ok: false, failures: validationFailures }, null, 2)
  );
  console.error('Visual capture validation failed:');
  for (const failure of validationFailures) {
    console.error(`- ${failure}`);
  }
  process.exitCode = 1;
}

await runFooterInteractionProof({ routes, baseUrl, outDir, exactHead });
