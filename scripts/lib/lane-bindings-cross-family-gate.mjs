#!/usr/bin/env node
/**
 * Lane bindings maintenance enqueue gate (JOV-18541).
 * stdin: JSON from scripts/lanes/bindings.py `_cross_family_enqueue_evidence`.
 */
import { readFileSync } from 'node:fs';
import {
  evaluateCrossFamilyLaneAdmission,
  mapGraphqlReviewThreads,
} from './cross-family-lane-admission.mjs';

const input = JSON.parse(readFileSync(0, 'utf8'));
const admission = evaluateCrossFamilyLaneAdmission({
  pr: {
    headRefName: String(input.headRefName ?? ''),
    body: String(input.body ?? ''),
    authorLogin: String(input.authorLogin ?? ''),
  },
  headSha: String(input.headRefOid ?? ''),
  comments: input.comments ?? [],
  reviews: input.reviews ?? [],
  reviewThreads: mapGraphqlReviewThreads(input.reviewThreadNodes ?? []),
});
process.stdout.write(`${JSON.stringify(admission)}\n`);
process.exit(admission.allowed ? 0 : 1);
