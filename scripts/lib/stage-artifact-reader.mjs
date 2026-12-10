/**
 * Bounded, byte-preserving stage-artifact reader (JOV-6783 / JOV-16429).
 *
 * Uses the GitHub REST numeric-artifact-ID endpoint
 * (`repos/<owner>/<repo>/actions/artifacts/<id>/zip`) via `packages/api-client/gh.ts`
 * so artifact transfers use `core` read accounting (`write: false`,
 * `idempotent: true`) and never consume GraphQL write-spacing budget.
 */
// api-budget: github-actions-token 120/hr - REST artifact zip reads during shipping-slo stage collect (report priority, ARTIFACT_CAP sampling).

/**
 * @typedef {import('../../packages/api-client/gh.ts').RunGhOptions} RunGhOptions
 * @typedef {Pick<RunGhOptions, 'priority' | 'env'>} StageArtifactGhOpts
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ARTIFACT_FEED_MAX_BYTES = 16 * 1024 * 1024;
export const ARTIFACT_SPEC_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._-]*\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/;

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ZIP_LOCAL_HEADER = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_ARCHIVE = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

/**
 * Validate and split a manifest artifact spec (`<artifact-name>/<entry-path>`).
 * Rejects prose, whitespace, absolute paths, and `..` traversal segments.
 */
export function parseArtifactSpec(artifact) {
  const raw = String(artifact ?? '').trim();
  if (!ARTIFACT_SPEC_PATTERN.test(raw))
    throw new Error(`invalid artifact spec <name>/<file>: ${artifact}`);
  const slash = raw.indexOf('/');
  const name = raw.slice(0, slash);
  const file = raw.slice(slash + 1);
  if (
    file
      .split('/')
      .some(segment => !segment || segment === '.' || segment === '..')
  )
    throw new Error(`unsafe artifact entry path: ${artifact}`);
  return { name, file };
}

/** Build the REST GET args that stay on `core` read accounting in `ghShape`. */
export function artifactZipArgs(repository, artifactId) {
  if (!REPO_PATTERN.test(String(repository ?? '')))
    throw new Error(`invalid repository: ${repository}`);
  const id = Number(artifactId);
  if (!Number.isSafeInteger(id) || id <= 0)
    throw new Error(`invalid artifact id: ${artifactId}`);
  return ['api', `repos/${repository}/actions/artifacts/${id}/zip`];
}

export class ArtifactReadError extends Error {
  /**
   * @param {string} reason
   * @param {string} message
   */
  constructor(reason, message) {
    super(message);
    this.name = 'ArtifactReadError';
    this.reason = reason;
  }
}

function classifyTransferError(code, stderr) {
  const detail = String(stderr ?? '').trim();
  if (
    code === 75 ||
    /deferred|write-spacing|rate limit|retry-after/i.test(detail)
  )
    return new ArtifactReadError(
      'deferred',
      `artifact download deferred (exit ${code}): ${detail.slice(0, 140)}`
    );
  if (/410|expired/i.test(detail))
    return new ArtifactReadError(
      'expired',
      `artifact expired: ${detail.slice(0, 140)}`
    );
  if (/404|not found/i.test(detail))
    return new ArtifactReadError(
      'not_found',
      `artifact not found: ${detail.slice(0, 140)}`
    );
  return new ArtifactReadError(
    'read_failed',
    `artifact download failed (exit ${code}): ${detail.slice(0, 140)}`
  );
}

/** Validate ZIP signature and extract the exact entry without traversal or prefix fuzz. */
export function extractArtifactEntry(
  zipBytes,
  entryPath,
  { maxBytes = ARTIFACT_FEED_MAX_BYTES, exec = execFileSync } = {}
) {
  const buffer = Buffer.isBuffer(zipBytes)
    ? zipBytes
    : Buffer.from(zipBytes ?? '');
  if (
    buffer.length < 4 ||
    (!buffer.subarray(0, 4).equals(ZIP_LOCAL_HEADER) &&
      !buffer.subarray(0, 4).equals(ZIP_EMPTY_ARCHIVE))
  ) {
    throw new ArtifactReadError(
      'malformed_zip',
      'artifact response is not a valid ZIP archive'
    );
  }
  const dir = mkdtempSync(join(tmpdir(), 'stage-artifact-'));
  const archivePath = join(dir, 'artifact.zip');
  try {
    writeFileSync(archivePath, buffer);
    let listing;
    try {
      listing = String(
        exec('unzip', ['-Z1', archivePath], {
          encoding: 'utf8',
          maxBuffer: 1_048_576,
          timeout: 5_000,
        })
      );
    } catch (error) {
      throw new ArtifactReadError(
        'malformed_zip',
        `failed to list ZIP entries: ${String(error?.message ?? error).slice(0, 120)}`
      );
    }
    const entries = listing
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean);
    if (!entries.includes(entryPath)) {
      throw new ArtifactReadError(
        'wrong_entry',
        `expected entry "${entryPath}" not found in archive (found: ${entries.slice(0, 4).join(', ') || 'none'})`
      );
    }
    let text;
    try {
      text = String(
        exec('unzip', ['-p', archivePath, entryPath], {
          encoding: 'utf8',
          maxBuffer: maxBytes + 1024,
          timeout: 10_000,
        })
      );
    } catch (error) {
      const msg = String(error?.message ?? error);
      if (/maxBuffer/i.test(msg))
        throw new ArtifactReadError(
          'oversized',
          'artifact entry exceeds size cap'
        );
      throw new ArtifactReadError(
        'malformed_zip',
        `failed to extract "${entryPath}": ${msg.slice(0, 120)}`
      );
    }
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new ArtifactReadError('oversized', 'feed exceeds size cap');
    }
    return text;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Default byte-preserving REST artifact downloader backed by `packages/api-client/gh.ts`.
 * Keeps repo/credential scope, read-bucket accounting, and bounded deferral handling.
 * @param {readonly string[]} args
 * @param {StageArtifactGhOpts} [options]
 */
async function defaultFetchArchiveBytes(args, options = {}) {
  const { priority = 'report', env } = options;
  const { runGh, ghStdoutBytes } = await import(
    '../../packages/api-client/gh.ts'
  );
  const result = await runGh(args, {
    priority,
    ...(env ? { env } : {}),
  });
  if (result.code !== 0)
    throw classifyTransferError(result.code, result.stderr);
  return ghStdoutBytes(result.stdout, args);
}

/**
 * Create a stage artifact reader bound to numeric artifact ID, run ID, and
 * run attempt. Preserves provenance on every successful read.
 * @param {object} [config]
 * @param {(args: readonly string[], options: StageArtifactGhOpts) => Promise<Buffer>} [config.fetchArchiveBytes]
 * @param {typeof execFileSync} [config.exec]
 * @param {number} [config.maxBytes]
 * @param {RunGhOptions['priority']} [config.priority]
 * @param {RunGhOptions['env']} [config.env]
 */
export function createStageArtifactReader({
  fetchArchiveBytes = defaultFetchArchiveBytes,
  exec = execFileSync,
  maxBytes = ARTIFACT_FEED_MAX_BYTES,
  priority = 'report',
  env = undefined,
} = {}) {
  return async ({
    id,
    repository,
    run,
    runAttempt = null,
    name,
    artifactName = name,
    file,
    expired = false,
    expectedRun = run,
    expectedRunAttempt = runAttempt,
  }) => {
    if (expired)
      throw new ArtifactReadError('expired', `artifact ${id} is expired`);
    if (artifactName && name && artifactName !== name) {
      throw new ArtifactReadError(
        'wrong_entry',
        `artifact name "${artifactName}" does not match expected "${name}"`
      );
    }
    if (!Number.isSafeInteger(Number(run)) || Number(run) <= 0) {
      throw new ArtifactReadError(
        'wrong_run',
        `artifact ${id} is missing a valid source run id`
      );
    }
    if (
      expectedRun !== undefined &&
      expectedRun !== null &&
      Number(run) !== Number(expectedRun)
    ) {
      throw new ArtifactReadError(
        'wrong_run',
        `artifact ${id} run ${run} does not match expected run ${expectedRun}`
      );
    }
    if (
      expectedRunAttempt !== undefined &&
      expectedRunAttempt !== null &&
      runAttempt !== undefined &&
      runAttempt !== null &&
      Number(runAttempt) !== Number(expectedRunAttempt)
    ) {
      throw new ArtifactReadError(
        'wrong_run',
        `artifact ${id} run attempt ${runAttempt} does not match expected attempt ${expectedRunAttempt}`
      );
    }
    const args = artifactZipArgs(repository, id);
    const zipBytes = await fetchArchiveBytes(args, { priority, env });
    const text = extractArtifactEntry(zipBytes, file, { maxBytes, exec });
    return {
      text,
      provenance: {
        artifactId: Number(id),
        artifactName: name,
        runId: Number(run),
        runAttempt:
          Number.isSafeInteger(Number(runAttempt)) && Number(runAttempt) > 0
            ? Number(runAttempt)
            : null,
        entry: file,
        sizeBytes: Buffer.byteLength(text, 'utf8'),
      },
    };
  };
}
