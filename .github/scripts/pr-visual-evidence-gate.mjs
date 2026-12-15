#!/usr/bin/env node
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CAPTURE_VIEWPORTS,
  REQUIRED_CAPTURE_VIEWPORTS,
  validateCaptureManifest,
} from './pr-visual-capture-manifest.mjs';
import { assertCaptureResponse } from './pr-visual-capture-not-found.mjs';
import { nativeVisualSurfaces } from './pr-visual-native-surfaces.mjs';
import {
  blockingCaptureRuntimeFailures,
  buildCaptureArtifactPaths,
  CRITICAL_JOURNEY_CAPTURE_SCHEMA,
  resolveCaptureJourneyId,
  routeChangedFiles,
} from './pr-visual-review.mjs';
import { captureStoryId } from './pr-visual-story-capture.mjs';
import { WAITLIST_CAPTURE_ROUTES } from './pr-visual-waitlist-capture.mjs';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function hasScreenshot(path) {
  try {
    const image = readFileSync(path);
    return (
      image.length > 33 &&
      image.subarray(0, 8).equals(PNG_SIGNATURE) &&
      image.toString('ascii', 12, 16) === 'IHDR' &&
      image.readUInt32BE(16) > 0 &&
      image.readUInt32BE(20) > 0
    );
  } catch {
    return false;
  }
}

const EXACT_SHA = /^[0-9a-f]{40}$/;

// The docs and native-only routing checkout contains just the visual scripts.
const requireWeb = createRequire(import.meta.url);

function hasWebScreenshot(path, viewport) {
  try {
    if (!lstatSync(path).isFile()) return false;
    const { validPlaywrightPng } = requireWeb(
      '../../scripts/lib/playwright-png.mjs'
    );
    const image = readFileSync(path);
    // Full-page captures can extend beyond the requested viewport.
    return (
      validPlaywrightPng(image) &&
      image.readUInt32BE(16) >= viewport.width &&
      image.readUInt32BE(20) >= viewport.height
    );
  } catch {
    return false;
  }
}

function matchesTargets(expected, actual) {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    expected.every((value, index) => value === actual[index])
  );
}

function matchesRouting(routing) {
  if (
    !EXACT_SHA.test(routing.base_sha) ||
    routing.merge_base_available !== true ||
    !Array.isArray(routing.files) ||
    !routing.files.every(file => typeof file === 'string')
  )
    return false;
  const plan = routeChangedFiles(routing.files);
  return (
    plan.shouldReview === routing.shouldReview &&
    plan.review_status === routing.review_status &&
    matchesTargets(plan.routes, routing.routes) &&
    matchesTargets(plan.nativeScreens ?? [], routing.nativeScreens ?? [])
  );
}

function observedTarget({ route, observed }, baseUrl) {
  try {
    const { statusCode, finalUrl, runtimeFailures } = observed;
    if (!Number.isInteger(statusCode) || !Array.isArray(runtimeFailures))
      return false;
    assertCaptureResponse(route, {
      status: () => statusCode,
      ok: () => statusCode >= 200 && statusCode < 300,
    });
    // Recheck the final record. A page error can arrive during the screenshot.
    if (
      blockingCaptureRuntimeFailures(runtimeFailures, { route, baseUrl }).length
    )
      return false;
    const actual = new URL(finalUrl);
    // Storybook runs on a separate origin and verifies the exact story id.
    if (captureStoryId(route)) return actual.pathname + actual.search === route;
    if (WAITLIST_CAPTURE_ROUTES.some(([, path]) => path === route))
      return actual.href === new URL('/claim?plan=pro', baseUrl).href;
    const expected = new URL(route, baseUrl);
    return (
      actual.origin === expected.origin &&
      actual.pathname === expected.pathname &&
      (!expected.search || actual.search === expected.search)
    );
  } catch {
    return false;
  }
}

// The plan comes from the routing job. A partial capture cannot narrow it
// by dropping a route or viewport from its own manifest.
function webEvidenceErrors(artifactDir, routing) {
  const manifest = JSON.parse(
    readFileSync(join(artifactDir, 'manifest.json'), 'utf8')
  );
  const { routes, head_sha: head } = routing;
  if (
    !EXACT_SHA.test(head) ||
    routing.review_status !== 'advisory' ||
    !matchesRouting(routing)
  )
    return ['routing.json#plan'];
  if (manifest?.schema !== CRITICAL_JOURNEY_CAPTURE_SCHEMA)
    return ['manifest.json#schema'];
  if (manifest.sourceSha !== head) return ['manifest.json#sourceSha'];
  if (
    manifest.artifact?.revision !== head ||
    manifest.artifact.kind !== 'exact-source-head-local-production-build'
  )
    return ['manifest.json#artifact'];
  if (manifest.fixture?.revision !== head || manifest.fixture.mutable !== false)
    return ['manifest.json#fixture'];
  for (const name of REQUIRED_CAPTURE_VIEWPORTS) {
    const expected = CAPTURE_VIEWPORTS[name];
    for (const actual of [
      manifest.viewports?.[name],
      manifest.browser?.viewports?.[name],
    ]) {
      if (actual?.width !== expected.width || actual.height !== expected.height)
        return ['manifest.json#viewports'];
    }
  }
  const capturedRoutes = new Set(
    Array.isArray(manifest.routes) ? manifest.routes : []
  );
  if (
    !routes.length ||
    capturedRoutes.size !== routes.length ||
    manifest.routes.length !== routes.length ||
    !routes.every(route => capturedRoutes.has(route))
  )
    return ['manifest.json#routes'];

  // Keep raw capture errors and page contents out of the public check output.
  const validation = validateCaptureManifest(manifest, {
    routes,
    viewportNames: REQUIRED_CAPTURE_VIEWPORTS,
  });
  if (!validation.ok) return ['manifest.json#captures'];

  const missing = [];
  for (const capture of manifest.captures) {
    const { artifactPath, outputPath } = buildCaptureArtifactPaths({
      outDir: artifactDir,
      route: capture.route,
      viewportName: capture.viewport,
    });
    const journey =
      resolveCaptureJourneyId(capture.route) ??
      artifactPath.replace(/\.png$/, '');
    if (
      capture.assertion?.preserved !== true ||
      capture.assertion.id !== `route-render:${journey}` ||
      capture.observed?.coverage !== 'captured' ||
      !observedTarget(capture, manifest.artifact.baseUrl)
    )
      missing.push(`manifest.json#assertion:${artifactPath}`);
    if (
      capture.path !== artifactPath ||
      capture.evidence?.screenshot !== artifactPath ||
      !hasWebScreenshot(outputPath, CAPTURE_VIEWPORTS[capture.viewport])
    )
      missing.push(artifactPath);
  }
  return missing;
}

/**
 * JOV-5459: Visual ENOENT is FAIL, not advisory.
 * Missing routing/manifest or a failed capture stage fails the job.
 * A `cancelled` stage is also a failure: fail-closed means only `success`
 * (or a legitimately `skipped` lane) may pass — never an interrupted stage.
 *
 * When `expectedHeadSha` is supplied, the routing record must be bound to that
 * exact 40-hex PR head SHA; a malformed expectation or a mismatched/missing
 * `head_sha` is missing evidence, not a pass.
 *
 * @param {{
 *   artifactDir: string,
 *   stages: Record<string, string>,
 *   expectedHeadSha?: string,
 * }} input
 */
export function evaluateVisualEvidence({
  artifactDir,
  stages,
  expectedHeadSha,
}) {
  const failedStages = Object.entries(stages)
    .filter(([, outcome]) => outcome === 'failure' || outcome === 'cancelled')
    .map(([stage]) => stage);

  const missingEvidence = [];
  const routingPath = join(artifactDir, 'routing.json');
  const bindHead = expectedHeadSha !== undefined;
  if (bindHead && !EXACT_SHA.test(String(expectedHeadSha))) {
    missingEvidence.push('expected-head-sha');
  }

  let shouldReview = false;
  let webPlan;
  let nativeCaptures;
  let nativeSourceSha;
  if (!existsSync(routingPath)) {
    missingEvidence.push('routing.json');
  } else {
    try {
      const routing = JSON.parse(readFileSync(routingPath, 'utf8'));
      shouldReview = routing.shouldReview === true;
      if (
        typeof routing.shouldReview !== 'boolean' ||
        (!shouldReview &&
          (routing.nativeScreens?.length || !matchesRouting(routing))) ||
        (routing.nativeScreens?.length &&
          routing.files &&
          !routing.routes?.length &&
          !matchesRouting(routing))
      )
        missingEvidence.push('routing.json#shouldReview');
      const nativeScreens = routing.nativeScreens ?? [];
      if (shouldReview && (!nativeScreens.length || routing.routes?.length > 0))
        webPlan = routing;
      if (nativeScreens.length) {
        const directory = join(artifactDir, 'ios');
        try {
          const manifest = JSON.parse(
            readFileSync(join(directory, 'manifest.json'), 'utf8')
          );
          if (
            !EXACT_SHA.test(manifest.sourceSha) ||
            manifest.sourceSha !== routing.head_sha ||
            (bindHead && manifest.sourceSha !== expectedHeadSha)
          ) {
            missingEvidence.push('ios/manifest.json#sourceSha');
          }
          nativeSourceSha = manifest.sourceSha;
          nativeCaptures = [];
          for (const screen of nativeScreens) {
            const rows = manifest.nativeCaptures.filter(
              row => row.screen === screen
            );
            const screenshot = `${screen}.png`;
            const row = rows[0];
            const surface = nativeVisualSurfaces[screen];
            const matchesDevice =
              surface?.platform === 'macos'
                ? row?.device === 'Mac'
                : typeof row?.device === 'string' &&
                  row.device.startsWith('iPhone ');
            if (
              rows.length !== 1 ||
              !Object.hasOwn(nativeVisualSurfaces, screen) ||
              !matchesDevice ||
              row.appearance !== 'dark' ||
              row.screenshot !== screenshot ||
              !hasScreenshot(join(directory, screenshot))
            ) {
              missingEvidence.push(`ios/manifest.json#${screen}`);
            } else {
              nativeCaptures.push({ ...row, screenshot: `ios/${screenshot}` });
            }
          }
        } catch {
          missingEvidence.push('ios/manifest.json');
        }
      }
      for (const missing of Array.isArray(routing.missingCoverage)
        ? routing.missingCoverage
        : []) {
        missingEvidence.push(`unsupported-surface:${missing.file}`);
      }
      if (
        bindHead &&
        EXACT_SHA.test(String(expectedHeadSha)) &&
        routing.head_sha !== expectedHeadSha
      ) {
        missingEvidence.push('routing.json#head_sha');
      }
    } catch {
      missingEvidence.push('routing.json');
    }
  }

  if (webPlan && !missingEvidence.length) {
    for (const stage of ['build', 'server', 'capture']) {
      if (stages[stage] !== 'success' && !failedStages.includes(stage))
        failedStages.push(stage);
    }
    try {
      missingEvidence.push(...webEvidenceErrors(artifactDir, webPlan));
    } catch {
      missingEvidence.push('manifest.json');
    }
  }

  const ok = failedStages.length === 0 && missingEvidence.length === 0;
  let status = 'completed';
  if (!ok) status = 'unavailable';
  else if (!shouldReview) status = 'skipped';

  return {
    ok,
    status,
    advisory: false,
    stages,
    failedStages,
    missingEvidence,
    shouldReview,
    ...(nativeCaptures ? { nativeCaptures, nativeSourceSha } : {}),
  };
}

function main() {
  const artifactDir = process.env.PR_VISUAL_OUT || 'pr-visual-artifacts';
  mkdirSync(artifactDir, { recursive: true });
  const stages = {
    build: process.env.BUILD_OUTCOME || 'skipped',
    server: process.env.SERVER_OUTCOME || 'skipped',
    capture: process.env.CAPTURE_OUTCOME || 'skipped',
    native: process.env.NATIVE_OUTCOME || 'skipped',
    nativeDownload: process.env.NATIVE_DOWNLOAD_OUTCOME || 'skipped',
  };
  // The CLI always binds evidence to the exact PR head; an unset expectation
  // is malformed evidence (fail closed), never an unbound pass.
  const result = evaluateVisualEvidence({
    artifactDir,
    stages,
    expectedHeadSha: process.env.PR_VISUAL_EXPECTED_HEAD_SHA ?? '',
  });
  writeFileSync(
    join(artifactDir, 'advisory-outcome.json'),
    `${JSON.stringify(
      {
        status: result.status,
        advisory: false,
        stages: result.stages,
        failedStages: result.failedStages,
        missingEvidence: result.missingEvidence,
      },
      null,
      2
    )}\n`
  );
  if (!result.ok) {
    const parts = [...result.failedStages, ...result.missingEvidence];
    console.error(
      `::error::Visual capture evidence is missing or failed at: ${parts.join(
        ', '
      )}. Visual ENOENT is FAIL, not advisory (JOV-5459).`
    );
    process.exit(1);
  }
  if (result.nativeCaptures) {
    const path = join(artifactDir, 'manifest.json');
    const manifest = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : {};
    writeFileSync(
      path,
      JSON.stringify(
        {
          ...manifest,
          sourceSha: result.nativeSourceSha,
          nativeCaptures: result.nativeCaptures,
        },
        null,
        2
      )
    );
  }
  console.log(`Visual evidence gate passed (status: ${result.status}).`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
