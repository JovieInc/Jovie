/**
 * One reader interface for Capy review evidence.
 * Today: GitHub review comments. Later: a Capy API read can replace the
 * GitHub reader without changing the approval rule.
 *
 * Both readers return interim evidence. Neither result is an approval.
 */
import { readGithubCapyReviewEvidence } from './capy-github-review-reader.mjs';

export const CAPY_REVIEW_EVIDENCE_READERS = Object.freeze({
  github: 'github-review',
  api: 'capy-api',
});

/**
 * @param {{
 *   reader?: 'github-review' | 'capy-api',
 *   reviews?: object[],
 *   threads?: object[],
 *   headSha: string,
 *   apiRound?: object | null,
 * }} input
 */
export function readCapyReviewEvidence(input) {
  const reader = input?.reader ?? CAPY_REVIEW_EVIDENCE_READERS.github;
  if (reader === CAPY_REVIEW_EVIDENCE_READERS.api) {
    return {
      reader: CAPY_REVIEW_EVIDENCE_READERS.api,
      evidenceClass: 'interim',
      approval: false,
      headSha: String(input?.headSha ?? '').toLowerCase(),
      reviews: [],
      rejected: [],
      latestExactHead: null,
      openHighFindings: [],
      report: 'none',
      reason: 'api-reader-not-configured',
    };
  }
  return readGithubCapyReviewEvidence({
    reviews: input?.reviews ?? [],
    threads: input?.threads ?? [],
    headSha: input?.headSha ?? '',
  });
}
