/**
 * Interim reader for Capy's existing GitHub pull-request reviews.
 * Not approval. Model and base are not stated on these reviews.
 *
 * Accept only capy-ai[bot] by GitHub account id 230910855.
 * Commit comes from GitHub commit_id. Unrecognised wording is unknown,
 * never "no issues". A review on an older head is stale.
 */

export const CAPY_REVIEW_ACCOUNT_ID = 230910855;
export const CAPY_REVIEW_LOGIN = 'capy-ai[bot]';
export const CAPY_GITHUB_REVIEW_READER = 'github-review';

const BADGE_RE =
  /<!--\s*capy-badge:start\s*-->[\s\S]*?<!--\s*capy-badge:end\s*-->/gi;
const NO_ISSUES_RE =
  /^Capy found no issues\.(?: It also left \d+ notes?, which you can read in Capy\.)?$/;
const FINDINGS_RE =
  /^Capy found \d+ potential issues? \([^)]+\)(?: but didn't post (?:it|them|\d+ of them) here\. View (?:it|them) in Capy\.)?\.?(?: It also left \d+ notes?, which you can read in Capy\.)?$/;
const ADVISORY_FINDINGS_RE =
  /Advisory review by .+, a Capy agent[\s\S]*Verdict:\s*not approved yet/i;
const SHA40 = /^[0-9a-f]{40}$/i;
/** @param {string} body */
export function capyCommentSeverity(body = '') {
  const text = String(body ?? '');
  if (/\*\*Critical Severity\*\*/i.test(text)) return 'critical';
  if (/\*\*High Severity\*\*/i.test(text)) return 'high';
  if (/\*\*Medium Severity\*\*/i.test(text)) return 'medium';
  if (/\*\*Low Severity\*\*/i.test(text)) return 'low';
  return 'unknown';
}

/**
 * An unresolved high or critical Capy thread stays open after a later
 * "no issues" review. Resolution is the only clear.
 * @param {Array<{
 *   isResolved?: boolean,
 *   comments?: Array<{
 *     body?: string,
 *     authorDatabaseId?: number,
 *     user?: { id?: number },
 *     originalCommitOid?: string,
 *   }>,
 * }>} threads
 */
export function openHighCapyFindings(threads = []) {
  const open = [];
  for (const thread of threads) {
    if (thread?.isResolved) continue;
    const first = thread?.comments?.[0];
    const accountId = Number(first?.authorDatabaseId ?? first?.user?.id ?? NaN);
    if (accountId !== CAPY_REVIEW_ACCOUNT_ID) continue;
    const severity = capyCommentSeverity(first?.body ?? '');
    if (severity !== 'high' && severity !== 'critical') continue;
    open.push({
      severity,
      originalCommitOid: String(first?.originalCommitOid ?? '').toLowerCase(),
      summary:
        String(first?.body ?? '')
          .split('\n')
          .find(line => line.trim())
          ?.replace(/^#+\s*/, '')
          .trim() ?? '',
    });
  }
  return open;
}

/** @param {string} body */
export function stripCapyBadge(body = '') {
  return String(body ?? '')
    .replace(BADGE_RE, '')
    .trim();
}

/**
 * @param {string} body
 * @returns {{ verdict: 'no-issues' | 'findings' | 'unknown', findings: string | null, notes: number }}
 */
export function parseCapyReviewWording(body = '') {
  const text = stripCapyBadge(body);
  if (!text) {
    return { verdict: 'unknown', findings: null, notes: 0 };
  }
  const notesMatch = text.match(/It also left (\d+) notes?/i);
  const notes = notesMatch ? Number(notesMatch[1]) : 0;
  if (NO_ISSUES_RE.test(text)) {
    return { verdict: 'no-issues', findings: null, notes };
  }
  if (FINDINGS_RE.test(text) || ADVISORY_FINDINGS_RE.test(text)) {
    return { verdict: 'findings', findings: text.split('\n')[0], notes };
  }
  return { verdict: 'unknown', findings: null, notes: 0 };
}

/**
 * @param {{
 *   reviews?: Array<{
 *     id?: number,
 *     body?: string,
 *     state?: string,
 *     commit_id?: string,
 *     submitted_at?: string,
 *     user?: { id?: number, login?: string, type?: string },
 *   }>,
 *   headSha: string,
 *   threads?: object[],
 * }} input
 */
export function readGithubCapyReviewEvidence(input) {
  const headSha = String(input?.headSha ?? '').toLowerCase();
  const accepted = [];
  const rejected = [];
  for (const review of input?.reviews ?? []) {
    const accountId = Number(review?.user?.id);
    if (accountId !== CAPY_REVIEW_ACCOUNT_ID) {
      rejected.push({
        id: review?.id ?? null,
        reason: 'reviewer-account-id-not-capy',
        accountId: Number.isFinite(accountId) ? accountId : null,
        login: review?.user?.login ?? '',
      });
      continue;
    }
    const commitId = String(review?.commit_id ?? '').toLowerCase();
    const wording = parseCapyReviewWording(review?.body ?? '');
    const stale = !SHA40.test(commitId) || commitId !== headSha;
    accepted.push({
      evidenceClass: 'interim',
      approval: false,
      source: CAPY_GITHUB_REVIEW_READER,
      reviewId: review?.id ?? null,
      reviewerAccountId: CAPY_REVIEW_ACCOUNT_ID,
      reviewerLogin: CAPY_REVIEW_LOGIN,
      state: String(review?.state ?? ''),
      commitId,
      headSha,
      headBinding: stale ? 'stale' : 'exact-head',
      verdict: wording.verdict,
      findings: wording.findings,
      notes: wording.notes,
      model: 'not stated',
      base: 'not stated',
      submittedAt: review?.submitted_at ?? '',
      reason: stale
        ? 'review commit_id is not the current head'
        : wording.verdict === 'unknown'
          ? 'review wording is not recognised'
          : 'interim GitHub review evidence, not approval',
    });
  }
  accepted.sort((a, b) =>
    String(a.submittedAt).localeCompare(String(b.submittedAt))
  );
  const latestExact = [...accepted]
    .reverse()
    .find(row => row.headBinding === 'exact-head');
  const openHighFindings = openHighCapyFindings(input?.threads ?? []);
  const report =
    openHighFindings.length > 0
      ? 'open high finding'
      : (latestExact?.verdict ?? 'none');
  return {
    reader: CAPY_GITHUB_REVIEW_READER,
    evidenceClass: 'interim',
    approval: false,
    headSha,
    reviews: accepted,
    rejected,
    latestExactHead: latestExact ?? null,
    openHighFindings,
    report,
  };
}
