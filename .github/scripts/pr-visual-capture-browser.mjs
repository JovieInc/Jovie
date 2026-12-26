import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expandTargets } from '../../scripts/eyes/plan.mjs';
import { syntheticBrowser } from '../../scripts/lib/synthetic-browser.cjs';
import {
  CRITICAL_JOURNEY_CAPTURE_SCHEMA,
  MAX_CAPTURE_WORKERS,
  sanitizeCaptureText,
  summarizeScriptedCaptures,
} from './pr-visual-review.mjs';

export function captureManifest({
  exactHead,
  baseUrl,
  browserVersion,
  viewports,
  routes,
  captures,
  workers,
  timeoutMs,
  circuitBreakerFailures,
}) {
  return {
    schema: CRITICAL_JOURNEY_CAPTURE_SCHEMA,
    sourceSha: exactHead,
    scope: { kind: 'risk-selected-subset', fullInventoryCoverage: false },
    artifact: {
      kind: 'exact-source-head-local-production-build',
      revision: exactHead,
      baseUrl,
    },
    configuration: {
      authMode: 'secretless-synthetic',
      retries: 0,
      timeoutMs,
      stepLimit: 6,
      spendLimitUsd: 0,
      circuitBreakerFailures,
    },
    fixture: {
      revision: exactHead,
      mutable: false,
      isolation: 'per-browser-context',
    },
    browser: { name: 'chromium', version: browserVersion, viewports },
    workerCeiling: MAX_CAPTURE_WORKERS,
    workers,
    summary: summarizeScriptedCaptures(captures),
    exploratory: { status: 'not-run', findings: [] },
    semanticReview: { status: 'not-run', observations: [] },
    routes,
    viewports,
    captures,
  };
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return '[invalid-url]';
  }
}

export function sanitizeRuntimeFailures(failures) {
  return failures.map(failure => ({
    ...failure,
    ...(failure.message
      ? { message: sanitizeCaptureText(failure.message) }
      : {}),
    ...(failure.url ? { url: safeUrl(failure.url) } : {}),
  }));
}

export function captureTargets(routes, storyFiles, viewports, storybook, eyes) {
  const selected = eyes
    ? expandTargets({ routes, stories: storyFiles }, storybook?.entries)
    : { targets: routes.map(route => ({ route })), missingStories: [] };
  return {
    missingStories: selected.missingStories,
    targets: selected.targets.flatMap(target =>
      Object.entries(viewports).map(([viewportName, viewport]) => ({
        ...target,
        viewportName,
        viewport,
      }))
    ),
  };
}

function localOnly(origins) {
  return request =>
    origins.includes(new URL(request.request().url()).origin)
      ? request.continue()
      : request.abort('blockedbyclient');
}

export async function warmStorybook(browser, storybook, eyes) {
  const page = await browser.newPage(syntheticBrowser());
  try {
    if (eyes) await page.route('**/*', localOnly([storybook.origin]));
    await page.goto(`${storybook.origin}/iframe.html`, { timeout: 180_000 });
    await page.waitForFunction(() => globalThis.__STORYBOOK_PREVIEW__, null, {
      timeout: 180_000,
    });
  } finally {
    await page.close();
  }
}

export async function restrictToSyntheticOrigins(context, origins) {
  await context.route('**/*', localOnly(origins));
  await context.routeWebSocket(/.*/, socket => {
    if (origins.includes(new URL(socket.url()).origin.replace(/^ws/, 'http')))
      socket.connectToServer();
    else socket.close();
  });
  await context.addInitScript(() => {
    localStorage.setItem('jovie-theme', 'dark');
    localStorage.setItem('jovie-theme-storybook', 'dark');
  });
}

export async function assertDarkFixture(page, expected) {
  const actual = new URL(page.url());
  if (
    actual.origin !== expected.origin ||
    actual.pathname !== expected.pathname ||
    actual.search !== expected.search
  )
    throw new Error('Capture redirected away from the requested fixture');
  await page.waitForFunction(
    () =>
      document.documentElement.classList.contains('dark') &&
      !document.documentElement.classList.contains('light'),
    null,
    { timeout: 5_000 }
  );
}

export function writeEyesCaptures(outDir, missingStories, captures) {
  return writeFile(
    join(outDir, 'eyes-captures.json'),
    JSON.stringify({
      missingStories,
      captures: captures.map(
        ({ route, source, persona, viewport, path, status, captureMs }) => ({
          route,
          source,
          persona,
          viewport,
          path,
          status,
          captureMs: captureMs ?? 0,
        })
      ),
    })
  );
}
