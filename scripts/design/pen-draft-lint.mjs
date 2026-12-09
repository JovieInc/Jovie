/** Run the existing Pen lint against exactly the node exported for approval. */
import { readFileSync } from 'node:fs';
import { ledgerContentHash, sha256 } from '../anti-slop/founder-feedback.mjs';

const PREFIX = 'PEN_DRAFT_FINDINGS ';
const source = readFileSync(
  new URL('./pen-marketing-lint.js', import.meta.url),
  'utf8'
);

/** @param {string} nodeId */
export function draftLintProgram(nodeId) {
  return String.raw`
try {
  ((globalThis) => {
${source}
  })({
    ROOT: ${JSON.stringify(nodeId)},
    Get,
    Print: text => Print(${JSON.stringify(PREFIX)} + JSON.stringify(
      text === 'pen-marketing-lint: clean' ? [] : text.split('\n')
    )),
  });
} catch {
  // The picture has already been exported and still goes to approval.
}
`;
}

/** @param {string} stdout */
export function parseDraftFindings(stdout) {
  for (const line of stdout.split('\n')) {
    const at = line.indexOf(PREFIX);
    if (at === -1) continue;
    try {
      const findings = JSON.parse(line.slice(at + PREFIX.length));
      if (
        Array.isArray(findings) &&
        findings.every(item => typeof item === 'string')
      )
        return { findings };
    } catch {
      // Leave the picture publishable if Pen did not finish the lint.
    }
  }
  return null;
}

/** @param {string[]} findings @param {string} runUrl */
export function findingsComment(findings, runUrl) {
  const lines = findings.map(finding =>
    finding
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[\\[\]<>*_`]/g, '\\$&')
  );
  return [
    `Pen design findings for ${runUrl}`,
    '',
    ...lines.map(line => `- ${line}`),
  ].join('\n');
}

const designMdDigest = sha256(
  readFileSync(new URL('../../DESIGN.md', import.meta.url), 'utf8')
);

/**
 * One captured case per finding. A run and node identify the observation.
 * @param {{frame: string, findings: string[], runUrl: string, capturedAt?: string}} input
 */
export function draftLedgerRows({
  frame,
  findings,
  runUrl,
  capturedAt = new Date().toISOString(),
}) {
  return [...new Set(findings)].map(finding => {
    const originalPrompt =
      'Run the Pen design rules on the frame exported for approval.';
    const ruleKey =
      finding
        .split(':')[0]
        .toLowerCase()
        .match(/[a-z]+/g)
        ?.slice(0, 6)
        .join('-') || 'pen-draft-lint';
    const scope = ['pen-draft', frame];
    const statement = `${finding.replace(/\s+/g, ' ').trim()} (${runUrl})`;
    const contentHash = ledgerContentHash({ ruleKey, statement, scope });
    return {
      schemaVersion: 1,
      entryId: `pen-draft-${contentHash.slice(7)}`,
      contentHash,
      ruleKey,
      stage: 'captured',
      stageHistory: [
        { stage: 'captured', at: capturedAt, reviewer: 'pen-draft-lint' },
      ],
      authority: 'candidate',
      scope,
      confidence: 0.5,
      statement,
      originalPrompt,
      transcriptExcerpt: null,
      transcriptDigest: sha256(finding),
      targetRoot: 'pen-draft',
      componentIdentity: frame,
      founderOutcome: 'pending',
      evidence: [
        {
          kind: 'pen-receipt',
          ref: runUrl,
          digest: sha256(finding),
          capturedAt,
        },
      ],
      evidenceGaps: [
        'Automated node finding. No before/after screenshot pair or founder decision.',
      ],
      independentSurfaceKeys: [frame],
      conflictCheck: { designMdDigest, registryDigests: [], conflicts: [] },
      modelReviews: [],
      enforcementRefs: [],
      rollback:
        'Keep this observation for provenance if it is rejected or superseded.',
      supersedesEntryId: null,
      capturedAt,
      updatedAt: capturedAt,
    };
  });
}

/**
 * @param {(op: string, query: string, variables: object) => Promise<{ok: boolean, data?: any, reason?: string}>} request
 * @param {string} issueId
 * @param {string} body
 */
export async function postFindings(request, issueId, body) {
  let after = null;
  do {
    const existing = await request(
      'pen_lint_find',
      `query PenDraftLintComments($id: String!, $after: String) {
        issue(id: $id) {
          comments(first: 50, after: $after) {
            nodes { body }
            pageInfo { hasNextPage endCursor }
          }
        }
      }`,
      { id: issueId, after }
    );
    if (!existing.ok) return existing;
    const comments = existing.data?.issue?.comments;
    if (!Array.isArray(comments?.nodes))
      return { ok: false, reason: 'pen_lint_comments_unavailable' };
    if (comments.nodes.some(comment => comment.body === body))
      return { ok: true };
    after = comments.pageInfo?.hasNextPage ? comments.pageInfo.endCursor : null;
  } while (after);
  // A timed-out mutation may have landed. A rerun checks the existing comment.
  const posted = await request(
    'pen_lint_post',
    `mutation PenDraftLintComment($id: String!, $body: String!) {
      commentCreate(input: { issueId: $id, body: $body }) { success }
    }`,
    { id: issueId, body }
  );
  if (!posted.ok) return posted;
  return posted.data?.commentCreate?.success
    ? { ok: true }
    : { ok: false, reason: 'pen_lint_comment_unsuccessful' };
}
