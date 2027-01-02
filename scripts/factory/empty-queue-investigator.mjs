import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  buildFailureEvent,
  classifyEmptyQueue,
  linearIssueBody,
  SHIPPING_REPOS,
} from './empty-queue-classify.mjs';
import { fetchRepoSnapshot } from './empty-queue-fetch.mjs';

export * from './empty-queue-classify.mjs';
export * from './empty-queue-fetch.mjs';

async function enrollGuards() {
  const module = new URL(
    '../lib/factory-silent-stall-guards.mjs',
    import.meta.url
  );
  return existsSync(module) ? import(module.href) : null;
}

export async function investigateAll({
  repos = SHIPPING_REPOS,
  backlogCount = 0,
  runGh = undefined,
  guards = undefined,
} = {}) {
  const failures = {};
  const errors = [];
  for (const repo of new Set(repos)) {
    try {
      const snapshot = await fetchRepoSnapshot(repo, { runGh });
      if (snapshot.queueDepth !== 0) continue;
      if (repo === 'JovieInc/Jovie') {
        snapshot.backlogCount = backlogCount;
        const owner = guards === undefined ? await enrollGuards() : guards;
        if (owner) {
          const events = owner.buildEnqueueGuardEvents({
            prs: snapshot.openPrs,
            queueFreeze: snapshot.queueFreeze,
            link: `https://github.com/${repo}/actions`,
          });
          if (
            events.some(
              e => e.fingerprint === owner.QUEUE_FREEZE_STALL_FINGERPRINT
            )
          )
            continue;
          snapshot.openPrs = snapshot.openPrs.filter(
            pr =>
              !events.some(
                e =>
                  e.fingerprint ===
                  `${owner.PARKED_GREEN_STALL_FINGERPRINT_PREFIX}${pr.number}`
              )
          );
        }
      }
      const report = classifyEmptyQueue(snapshot);
      if (report) {
        failures[repo] = {
          event: buildFailureEvent(report),
          investigation: linearIssueBody(report),
          summary: `Native merge queue empty with demand: ${report.rootCause}. See the Linear investigation for exact heads.`,
        };
      }
    } catch {
      errors.push(repo);
    }
  }
  return { failures, errors };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const backlogCount = Number(process.argv[2] ?? 0);
  process.stdout.write(JSON.stringify(await investigateAll({ backlogCount })));
}
