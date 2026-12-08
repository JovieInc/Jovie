// api-budget: github-actions-token 60/hr - paginated artifact listings for shipping-slo stage sources (report priority).
import {
  createStageArtifactReader,
  parseArtifactSpec,
} from './stage-artifact-reader.mjs';
import { parseStageEventFeed } from './stage-events.mjs';
import { parseGhOutput } from './stage-gh-output.mjs';

export const ARTIFACT_CAP = 60;
const ARTIFACT_PAGE_CAP = 20;

/**
 * Non-expired artifacts named `name` created inside the window, newest first.
 * Each row carries artifact ID, producing run id and run attempt for bound reads.
 */
export function listArtifacts({ gh, repository, name, sinceMs }) {
  const rows = [];
  for (let page = 1; page <= ARTIFACT_PAGE_CAP; page += 1) {
    const parsed = parseGhOutput(
      gh([
        'api',
        `repos/${repository}/actions/artifacts?name=${encodeURIComponent(name)}&per_page=100&page=${page}`,
        '--jq',
        '.artifacts[] | {id, name, created_at, expired, sizeInBytes: .size_in_bytes, run: .workflow_run.id, runAttempt: .workflow_run.run_attempt} | tojson',
      ])
    );
    const batch = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    for (const row of batch) {
      const at = Date.parse(row?.created_at ?? '');
      if (!row?.expired && row?.run && Number.isFinite(at) && at >= sinceMs)
        rows.push({
          id: row.id,
          name: row.name ?? name,
          run: row.run,
          runAttempt: row.runAttempt ?? null,
          expired: Boolean(row.expired),
          sizeInBytes: row.sizeInBytes ?? null,
          createdAt: at,
        });
    }
    const oldest = batch.at(-1)?.created_at;
    if (batch.length < 100 || Date.parse(oldest ?? '') < sinceMs) break;
  }
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

/** At most `cap` items spread evenly over the list (keeps first and last). */
export function sampleEvenly(items, cap = ARTIFACT_CAP) {
  if (items.length <= cap) return items;
  if (cap <= 1) return items.slice(0, cap);
  const picked = new Set();
  for (let i = 0; i < cap; i += 1)
    picked.add(Math.round((i * (items.length - 1)) / (cap - 1)));
  return [...picked].map(i => items[i]);
}

/** Default reader: REST artifact ZIP GET through packages/api-client/gh.ts. */
export function ghArtifactReader(_gh, opts = {}) {
  return createStageArtifactReader(opts);
}

/**
 * Rows from an artifact source (`artifact: "<name>/<file>"`): every sampled
 * artifact in the window, deduplicated by entityType, entityId and stage.
 */
export async function collectArtifactFeed({
  gh,
  readArtifact = ghArtifactReader(gh),
  repository,
  artifact,
  manifest,
  sinceMs,
  cap = ARTIFACT_CAP,
}) {
  const { name, file } = parseArtifactSpec(artifact);
  const listed = listArtifacts({ gh, repository, name, sinceMs });
  const sampled = sampleEvenly(listed, cap);
  const seen = new Map();
  const rejected = [];
  const provenance = [];
  const failureReasons = {};
  let read = 0;
  const failures = [];
  for (const row of sampled) {
    let text;
    try {
      const result = await readArtifact({
        id: row.id,
        repository,
        run: row.run,
        runAttempt: row.runAttempt ?? null,
        name,
        artifactName: row.name ?? name,
        file,
        expired: Boolean(row.expired),
      });
      text = typeof result === 'string' ? result : result?.text;
      if (result?.provenance && provenance.length < 5)
        provenance.push(result.provenance);
      read += 1;
    } catch (error) {
      const reason = error?.reason ?? 'read_failed';
      failureReasons[reason] = (failureReasons[reason] ?? 0) + 1;
      failures.push(
        `${row.id}(${reason}): ${String(error?.message ?? error).slice(0, 110)}`
      );
      continue;
    }
    const parsed = parseStageEventFeed(text, manifest);
    rejected.push(...parsed.rejected);
    for (const event of parsed.events) {
      const key = `${event.entityType}|${event.entityId}|${event.stage}`;
      if (!seen.has(key)) seen.set(key, event);
    }
  }
  if (sampled.length && !read)
    throw new Error(
      `no artifact readable (${failures.slice(0, 3).join('; ')})`
    );
  return {
    events: [...seen.values()],
    rejected,
    artifacts: { listed: listed.length, sampled: sampled.length, read },
    provenance,
    failureReasons,
    failures: failures.slice(0, 5),
  };
}
