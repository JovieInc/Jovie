#!/usr/bin/env node
/** JOV-18432: entrypoint for Main Merge Queue Writer Guard workflow (keeps yaml free of api host literals). */
import { checkMainQueueProvenance } from '../.github/scripts/verify-main-release-readiness.mjs';
import { withFleetRun } from './lib/fleet-ledger-client.mjs';
import { evaluateMainMergeQueueWriterGuard } from './lib/main-merge-queue-writer-guard.mjs';

const FLEET_LEDGER_AGENT = 'github:jovie:main-merge-queue-writer-guard';

const runKey = process.env.GITHUB_RUN_ID
  ? `gh:${process.env.GITHUB_RUN_ID}:${process.env.GITHUB_RUN_ATTEMPT ?? '1'}`
  : `main-merge-queue-writer-guard:${process.env.GITHUB_SHA ?? 'local'}`;

await withFleetRun(
  {
    agent: FLEET_LEDGER_AGENT,
    idempotencyKey: runKey,
    runKey,
    triggerKind: process.env.GITHUB_EVENT_NAME ?? 'unknown',
    triggerEventId: process.env.GITHUB_SHA,
    deadlineMs: 8 * 60_000,
    metadata: {
      repository: process.env.GITHUB_REPOSITORY,
      sha: process.env.GITHUB_SHA,
    },
  },
  async () => {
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
      return;
    }
    if (decision.ok) {
      console.log(`Main landing allowed: ${decision.reason}`);
      return;
    }
    const message = `Main commit ${process.env.GITHUB_SHA} was pushed by ${decision.pushActor} without merge-queue proof (${decision.reason}).`;
    console.error(`::error::${message}`);
    throw new Error(message);
  }
);
