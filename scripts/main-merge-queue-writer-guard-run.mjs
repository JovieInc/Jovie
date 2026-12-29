#!/usr/bin/env node
/** JOV-18432: entrypoint for Main Merge Queue Writer Guard workflow (keeps yaml free of api host literals). */
import { checkMainQueueProvenance } from '../.github/scripts/verify-main-release-readiness.mjs';
import { evaluateMainMergeQueueWriterGuard } from './lib/main-merge-queue-writer-guard.mjs';

const provenance = await checkMainQueueProvenance({
  repository: process.env.GITHUB_REPOSITORY,
  sha: process.env.GITHUB_SHA,
  token: process.env.GITHUB_TOKEN,
});

const decision = evaluateMainMergeQueueWriterGuard({
  pushActor: process.env.GITHUB_ACTOR,
  queueProven: provenance.queueProven === true,
  eventName: process.env.GITHUB_EVENT_NAME,
  ref: process.env.GITHUB_REF,
});

if (decision.skipped) {
  console.log(`Skipped: ${decision.reason}`);
  process.exit(0);
}
if (decision.ok) {
  console.log(`Main landing allowed: ${decision.reason}`);
  process.exit(0);
}
console.error(
  `::error::Main commit ${process.env.GITHUB_SHA} was pushed by ${decision.pushActor} without merge-queue proof (${decision.reason}).`
);
process.exit(1);
