#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { syntheticBrowser } from '../../scripts/lib/synthetic-browser.cjs';
import {
  assertAuthCapture,
  captureFixturePersona,
} from './pr-visual-auth-capture.mjs';
import {
  BLOG_ARTICLE_CAPTURE_ROUTE,
  blogAuthorPrefetch,
  navigateBlogArticleCapture,
} from './pr-visual-blog-article-capture.mjs';
import { installAccountCapture } from './pr-visual-capture-account.mjs';
import {
  assertBillingSuccessCapture,
  BILLING_SUCCESS_CAPTURE_ROUTE,
  installBillingSuccessCapture,
} from './pr-visual-capture-billing-success.mjs';
import {
  assertDarkFixture,
  captureManifest,
  captureTargets,
  restrictToSyntheticOrigins,
  sanitizeRuntimeFailures,
  warmStorybook,
  writeEyesCaptures,
} from './pr-visual-capture-browser.mjs';
import { boundCapture } from './pr-visual-capture-deadline.mjs';
import { watchDeadInternalRoutes } from './pr-visual-capture-first-party-status.mjs';
import { runFooterInteractionProof } from './pr-visual-capture-footer.mjs';
import { enforceShellGeometryRatchet } from './pr-visual-capture-geometry-ratchet.mjs';
import { prepareLaunchCapture } from './pr-visual-capture-launch.mjs';
import { dropLockedFrameNoise } from './pr-visual-capture-locked-frames.mjs';
import {
  assertCaptureResponse,
  assertCaptureSurface,
  isExpectedNotFoundConsoleError,
  isNotFoundCaptureRoute,
} from './pr-visual-capture-not-found.mjs';
import { installOnboardingCapture } from './pr-visual-capture-onboarding.mjs';
import { assertSharedViewCapture } from './pr-visual-capture-shared-view.mjs';
import {
  assertAuthenticatedShell,
  waitForAuthenticatedShell,
} from './pr-visual-capture-shell.mjs';
import {
  NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE,
  ONBOARDING_ENTRY_CAPTURE_ROUTE,
} from './pr-visual-capture-surfaces.mjs';
import { seedInsights } from './pr-visual-contacts-insights-capture.mjs';
import {
  applyPeopleCaptureOutcome,
  preparePeopleCapture,
} from './pr-visual-people-capture.mjs';
import {
  blockingCaptureRuntimeFailures,
  buildCaptureArtifactPaths,
  prepareContactsCapture,
  prepareLinksCapture,
  resolveCaptureJourneyId,
  resolveCaptureWorkerCount,
  runCapturePool,
  sanitizeCaptureText,
  validateCaptureManifest,
} from './pr-visual-review.mjs';
import {
  measureShellGeometry,
  writeShellGeometry,
} from './pr-visual-shell-geometry.mjs';
import {
  assertCapturedStory,
  captureStoryId,
  startCaptureStorybook,
  watchCaptureStory,
} from './pr-visual-story-capture.mjs';
import { assertWaitlistCapture } from './pr-visual-waitlist-capture.mjs';

const baseUrl = process.env.BASE_URL ?? 'http://127.0.0.1:3100';
const routes = JSON.parse(process.env.PR_VISUAL_ROUTES ?? '[]');
const eyes = process.env.PR_VISUAL_EYES === '1';
const storyFiles = eyes ? JSON.parse(process.env.PR_VISUAL_STORY_FILES) : [];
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
if (!Array.isArray(routes) || (routes.length === 0 && !storyFiles.length))
  throw new Error('No routes supplied');
if (!exactHead)
  throw new Error('Critical-journey capture requires an exact source SHA');

await mkdir(outDir, { recursive: true });
const workers = resolveCaptureWorkerCount(process.env.PR_VISUAL_WORKERS);
const browser = await chromium.launch({
  headless: true,
  ...(eyes && process.env.EYES_CHROMIUM_PATH
    ? { executablePath: process.env.EYES_CHROMIUM_PATH }
    : {}),
});
const browserVersion = browser.version();
let failureCount = 0;
let captures;
let storybook;
let missingStories = [];
try {
  storybook = await startCaptureStorybook(routes, {
    discover: storyFiles.length > 0,
    managed: eyes,
  });
  const selected = captureTargets(
    routes,
    storyFiles,
    viewports,
    storybook,
    eyes
  );
  missingStories = selected.missingStories;
  const targets = selected.targets;
  if (storybook) await warmStorybook(browser, storybook, eyes);
  const captureOne = async (target, index, handle) => {
    const { route, source, viewportName, viewport } = target;
    const started = performance.now();
    const sessionId = `context-${String(index + 1).padStart(2, '0')}`;
    const paths = buildCaptureArtifactPaths({
      outDir,
      route,
      viewportName,
    });
    const artifactPath = eyes
      ? `${index}-${paths.artifactPath}`
      : paths.artifactPath;
    const outputPath = eyes ? join(outDir, artifactPath) : paths.outputPath;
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
      ...(eyes ? { source, persona: captureFixturePersona(route) } : {}),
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
    Object.assign(handle, { result, actions });
    if (!eyes && failureCount >= CIRCUIT_BREAKER_FAILURES) {
      result.error = `Circuit breaker opened after ${failureCount} scripted capture failures.`;
      return result;
    }

    let context = null;
    let page = null;
    let tracingStarted = false;
    let failureRecorded = false;
    try {
      context = await browser.newContext(
        syntheticBrowser({
          viewport,
          colorScheme: 'dark',
          deviceScaleFactor: 1,
          serviceWorkers: 'block',
        })
      );
      handle.context = context;
      actions.push('create-isolated-browser-context');
      if (eyes) {
        await restrictToSyntheticOrigins(context, [baseUrl, storybook?.origin]);
      } else {
        await context.tracing.start({
          screenshots: true,
          snapshots: true,
          sources: false,
        });
        tracingStarted = true;
      }
      page = handle.page = await context.newPage();
      await installAccountCapture(page, route, baseUrl);
      await installOnboardingCapture(page, route);
      if (storyId) await watchCaptureStory(page, storyId);
      const prefetch = blogAuthorPrefetch(page, route, baseUrl);
      page.on('console', message => {
        if (
          message.type() === 'error' &&
          !prefetch.consumeConsoleError(message) &&
          !(eyes && message.text().includes('ERR_BLOCKED_BY_CLIENT')) &&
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
        if (prefetch.record(response))
          observed.authorPrefetchStatus = response.status();
        else if (response.status() >= 500)
          runtimeFailures.push({
            type: 'http-5xx',
            status: response.status(),
            url: response.url(),
          });
      });
      watchDeadInternalRoutes(page, runtimeFailures, {
        baseUrl,
        route,
        expectsMiss: isNotFoundCaptureRoute,
      });
      const expected = new URL(route, storyId ? storybook.origin : baseUrl);
      const isBillingSuccess = route === BILLING_SUCCESS_CAPTURE_ROUTE;
      if (isBillingSuccess) await installBillingSuccessCapture(page, expected);
      const url = expected.toString();
      const persona = captureFixturePersona(route);
      const requiresFixtureAuth = persona !== null;
      const navigationTimeout = eyes && !storyId ? 120_000 : CAPTURE_TIMEOUT_MS;
      if (persona) {
        actions.push(`bootstrap-${persona}-session`);
        const authEntryUrl = new URL(
          `/api/dev/test-auth/enter?persona=${persona}&redirect=${encodeURIComponent(route)}`,
          baseUrl
        );
        const authResponse = await context.request.get(
          authEntryUrl.toString(),
          { maxRedirects: 0, timeout: navigationTimeout }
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
        await seedInsights(page, expected, persona, exactHead);
      }
      actions.push(`navigate:${route}`);
      const publicWaitUntil =
        eyes || storyId ? 'domcontentloaded' : 'networkidle';
      const response =
        route === BLOG_ARTICLE_CAPTURE_ROUTE
          ? await navigateBlogArticleCapture(page, expected, navigationTimeout)
          : await page.goto(url, {
              waitUntil: requiresFixtureAuth
                ? 'domcontentloaded'
                : publicWaitUntil,
              timeout: navigationTimeout,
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
        actions.push('assert-onboarding-who-step');
        if (observed.finalUrl !== url)
          throw new Error(
            `Onboarding entry redirected to ${observed.finalUrl}.`
          );
        const step = page.getByTestId('onboarding-who-step');
        await step.waitFor({ state: 'visible', timeout: CAPTURE_TIMEOUT_MS });
        await step
          .getByRole('combobox', { name: 'Who are you?' })
          .waitFor({ state: 'visible', timeout: CAPTURE_TIMEOUT_MS });
        result.assertion.expectedOutcome =
          'The Who are you? step and its name field render on /start.';
      }
      if (route === NATIVE_SIGNIN_COMPLETION_CAPTURE_ROUTE) {
        actions.push('assert-native-sign-in-fallback');
        await page
          .getByRole('heading', { name: 'Sign-in did not complete' })
          .waitFor({ state: 'visible', timeout: CAPTURE_TIMEOUT_MS });
        result.assertion.expectedOutcome =
          'The native completion page shows sign-in recovery when opened without the Mac bridge.';
      }
      await assertWaitlistCapture(page, route, baseUrl, result.assertion);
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
      if (peopleState)
        applyPeopleCaptureOutcome(peopleState, observed, actions, result);
      const pageText = (await page.locator('body').innerText()).trim();
      observed.text = sanitizeCaptureText(pageText);
      actions.push('assert-original-route-outcome');
      if (!storyId) await assertCaptureSurface(page, route, pageText);
      if (isNotFoundCaptureRoute(route))
        result.assertion.expectedOutcome =
          'The requested path renders the not-found page.';
      await assertAuthenticatedShell(page, route);
      if (
        route.startsWith('/app/') &&
        /Welcome back|Continue with Google/.test(pageText)
      )
        throw new Error('Captured app route rendered sign-in shell');
      const blockingFailures = await dropLockedFrameNoise(
        page,
        blockingCaptureRuntimeFailures(runtimeFailures, { route, baseUrl })
      );
      if (blockingFailures.length > 0)
        throw new Error(
          `Captured route emitted runtime failures: ${JSON.stringify(sanitizeRuntimeFailures(blockingFailures))}`
        );
      if (!eyes && route.startsWith('/app/')) {
        result.shellGeometry = await measureShellGeometry(page);
      }
      if (eyes) await assertDarkFixture(page, expected);
      actions.push('capture-screenshot');
      await page.screenshot(
        eyes
          ? { path: outputPath, animations: 'disabled', caret: 'hide' }
          : { path: outputPath, fullPage: true }
      );
      result.status = 'captured';
      observed.coverage = 'captured';
    } catch (error) {
      result.status = 'failed';
      result.error = sanitizeCaptureText(error?.message ?? error);
      failureCount += 1;
      failureRecorded = true;
      console.error(`Capture failed ${route} ${viewportName}: ${result.error}`);
      if (!eyes)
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
    return eyes
      ? { ...result, captureMs: Math.round(performance.now() - started) }
      : result;
  };
  captures = await runCapturePool(targets, workers, boundCapture(captureOne));
} finally {
  storybook?.stop();
  await browser.close();
}
if (eyes) {
  await writeEyesCaptures(outDir, missingStories, captures);
  process.exit(0);
}
await writeShellGeometry({
  outDir,
  exactHead,
  browserVersion,
  viewports,
  captures,
});
if (!enforceShellGeometryRatchet(outDir)) process.exitCode = 1;
const evidenceManifest = captureManifest({
  exactHead,
  baseUrl,
  browserVersion,
  viewports,
  routes,
  captures,
  workers,
  timeoutMs: CAPTURE_TIMEOUT_MS,
  circuitBreakerFailures: CIRCUIT_BREAKER_FAILURES,
});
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
  for (const failure of validationFailures) console.error(`- ${failure}`);
  process.exitCode = 1;
}

await runFooterInteractionProof({ routes, baseUrl, outDir, exactHead });
