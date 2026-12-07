#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nativeVisualSurfaces } from './pr-visual-native-surfaces.mjs';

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
  const manifestPath = join(artifactDir, 'manifest.json');
  const bindHead = expectedHeadSha !== undefined;
  if (bindHead && !EXACT_SHA.test(String(expectedHeadSha))) {
    missingEvidence.push('expected-head-sha');
  }

  let shouldReview = false;
  let requiresWebManifest = false;
  let nativeCaptures;
  let nativeSourceSha;
  if (!existsSync(routingPath)) {
    missingEvidence.push('routing.json');
  } else {
    try {
      const routing = JSON.parse(readFileSync(routingPath, 'utf8'));
      shouldReview = Boolean(routing.shouldReview);
      const nativeScreens = routing.nativeScreens ?? [];
      requiresWebManifest =
        shouldReview && (!nativeScreens.length || routing.routes?.length > 0);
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

  if (requiresWebManifest && !existsSync(manifestPath)) {
    missingEvidence.push('manifest.json');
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
