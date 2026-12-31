import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordBuilderFamily } from '../builder-family-record.mjs';
import {
  CAPY_REVIEW_ACCOUNT_ID,
  parseCapyReviewWording,
  readGithubCapyReviewEvidence,
} from '../capy-github-review-reader.mjs';
import { readCapyReviewEvidence } from '../capy-review-evidence.mjs';

const HEAD = 'a19a9e26a30fe60b13efd6cfa4186a2584dea8c7';
const STALE = '4278219885a15ac4ab2ccd74f8c5f7071d68a2e1';

function capyReview(overrides = {}) {
  return {
    id: 1,
    state: 'COMMENTED',
    commit_id: HEAD,
    submitted_at: '2026-12-31T01:22:07Z',
    body: 'Capy found no issues.\n\n<!-- capy-badge:start -->badge<!-- capy-badge:end -->',
    user: { id: CAPY_REVIEW_ACCOUNT_ID, login: 'capy-ai[bot]', type: 'Bot' },
    ...overrides,
  };
}

describe('builder family record', () => {
  it('records unknown when the git author is Cursor Agent', () => {
    const record = recordBuilderFamily({
      headSha: HEAD,
      gitAuthorName: 'Cursor Agent',
      gitAuthorEmail: 'cursoragent@cursor.com',
      gitHubAuthorLogin: 'cursoragent',
      prBody: 'Builder-family: xai\nBuilder-model: grok-4.7\n',
      commitMessage: 'fix: something\n\nBuilder-family: xai\n',
    });
    expect(record.family).toBe('unknown');
    expect(record.status).toBe('unknown');
    expect(record.reason).toBe('git-author-names-tool-not-family');
    expect(record.headSha).toBe(HEAD);
    expect(record.needed).toMatch(/allowlisted GitHub App/);
  });

  it('does not treat PR body or commit message as proof', () => {
    const record = recordBuilderFamily({
      headSha: HEAD,
      prBody: 'Builder-family: anthropic',
      commitMessage: 'Builder-family: anthropic',
    });
    expect(record.family).toBe('unknown');
    expect(record.ignored.map(row => row.source)).toEqual(
      expect.arrayContaining(['pr-body', 'commit-message'])
    );
  });

  it('accepts a trusted runtime check bound to the head', () => {
    const record = recordBuilderFamily({
      headSha: HEAD,
      checkRuns: [
        {
          name: 'builder-runtime',
          head_sha: HEAD,
          app: { slug: 'example-runtime' },
          output: { summary: 'Builder-model: grok-4.7' },
        },
      ],
    });
    // No runtime app is allowlisted, so even a named check stays unknown.
    expect(record.family).toBe('unknown');
  });
});

describe('Capy GitHub review reader', () => {
  const live = [
    [30293, HEAD, 'Capy found no issues.', 'no-issues'],
    [
      30291,
      'a3f53978e7f769562f99ea9113015726f509264b',
      'Capy found no issues.',
      'no-issues',
    ],
    [
      30290,
      'e57b9acd52427f3e6683c94163696b595b6ecbdf',
      'Capy found no issues. It also left 1 note, which you can read in Capy.',
      'no-issues',
    ],
    [
      30267,
      '3764ed43875957dbb6f25411f2a41f38193e6bdd',
      'Capy found no issues. It also left 1 note, which you can read in Capy.',
      'no-issues',
    ],
    [
      30287,
      '0c557818479b96445c60103044bcdbd6666a9649',
      'Capy found no issues.',
      'no-issues',
    ],
    [
      30217,
      '8a7d6c0ff42eba5f9d0e1feb7f5565b4921058d6',
      'Capy found no issues. It also left 1 note, which you can read in Capy.',
      'no-issues',
    ],
    [
      30299,
      'b17c678e292447da69598f1c11ce72dc4573b9e5',
      'Capy found no issues. It also left 1 note, which you can read in Capy.',
      'no-issues',
    ],
    [
      30247,
      '82885d3971e31340655dff28d7f7e4fd40f0789f',
      'Capy found no issues.',
      'no-issues',
    ],
    [
      29489,
      'eec5c9e394ec33d6cdb1a53feb2385b54a724e71',
      'Capy found no issues. It also left 1 note, which you can read in Capy.',
      'no-issues',
    ],
    [
      30236,
      '747cf6eb21b86fd51c5ecd18c27a2ed9a52b8f47',
      'Capy found no issues. It also left 2 notes, which you can read in Capy.',
      'no-issues',
    ],
    [
      30305,
      '215f6228a6dfbe4f95339b35cef92735c3a4a84c',
      'Capy found no issues.',
      'no-issues',
    ],
    [
      30276,
      'f28490b35b84beb71a93edc53c2559a5ff617206',
      'Capy found 6 potential issues (2 high, 4 medium).',
      'findings',
    ],
    [
      29489,
      '51819edf7f882b312ea0a28939d6dd28c9d1711d',
      "**Advisory review by Claude Opus 5.6, a Capy agent, posted as `capy-ai[bot]`. It can't satisfy `skill-pack-review-gate`:** the gate counts only reviews from a user account that is a collaborator, member or owner and isn't the PR's author.\n\nHead reviewed: `51819edf7f882b312ea0a28939d6dd28c9d1711d`\n\n**Verdict: not approved yet.** I found nothing malicious, but two of the new instructions are wrong for this repo.",
      'findings',
    ],
    [
      30292,
      'a0bb29d0a726daf60f784ff68612613053a863dd',
      "Capy found 1 potential issue (1 low) but didn't post it here. View it in Capy.",
      'findings',
    ],
    [
      30206,
      '2fda066b6893f67f9d98fee3a64d1197557b479a',
      'Capy found 1 potential issue (1 medium). It also left 1 note, which you can read in Capy.',
      'findings',
    ],
    [
      30301,
      '090809fe10877e5ac392f84b7df536734a4294ee',
      "Capy found 2 potential issues (1 medium, 1 low) but didn't post 1 of them here. View it in Capy.",
      'findings',
    ],
  ];

  it.each(live)('parses live review on PR %s', (_pr, head, body, verdict) => {
    const headSha = String(head);
    const result = readGithubCapyReviewEvidence({
      headSha,
      reviews: [capyReview({ commit_id: headSha, body })],
    });
    expect(result.approval).toBe(false);
    expect(result.evidenceClass).toBe('interim');
    expect(result.latestExactHead?.verdict).toBe(verdict);
    expect(result.latestExactHead?.model).toBe('not stated');
    expect(result.latestExactHead?.base).toBe('not stated');
    expect(result.latestExactHead?.commitId).toBe(headSha);
  });

  it('reports an open high finding on #30299 after a later clean review', () => {
    const result = readGithubCapyReviewEvidence({
      headSha: 'b17c678e292447da69598f1c11ce72dc4573b9e5',
      reviews: [
        capyReview({
          id: 6568767477,
          commit_id: '31b972f08ade366c71b2aaecb3329ac813c6afc8',
          submitted_at: '2026-12-31T01:24:35Z',
          body: 'Capy found 1 potential issue (1 high).',
        }),
        capyReview({
          id: 6569015774,
          commit_id: 'b17c678e292447da69598f1c11ce72dc4573b9e5',
          submitted_at: '2026-12-31T01:50:51Z',
          body: 'Capy found no issues. It also left 1 note, which you can read in Capy.',
        }),
      ],
      threads: [
        {
          isResolved: false,
          comments: [
            {
              authorDatabaseId: CAPY_REVIEW_ACCOUNT_ID,
              originalCommitOid: '31b972f08ade366c71b2aaecb3329ac813c6afc8',
              body: '### The relocated alias gate lacks required protected-origin credentials\n\n**High Severity**\n\nThe failure occurs in the unchanged protected-origin bootstrap.',
            },
          ],
        },
      ],
    });
    expect(result.latestExactHead?.verdict).toBe('no-issues');
    expect(result.report).toBe('open high finding');
    expect(result.approval).toBe(false);
    expect(result.openHighFindings).toHaveLength(1);
  });

  it('marks an older head stale', () => {
    const result = readGithubCapyReviewEvidence({
      headSha: '3764ed43875957dbb6f25411f2a41f38193e6bdd',
      reviews: [
        capyReview({
          commit_id: STALE,
          body: 'Capy found no issues.',
        }),
      ],
    });
    expect(result.reviews[0].headBinding).toBe('stale');
    expect(result.latestExactHead).toBeNull();
  });

  it('rejects a spoofed login with the wrong account id', () => {
    const result = readGithubCapyReviewEvidence({
      headSha: HEAD,
      reviews: [
        capyReview({
          user: { id: 1, login: 'capy-ai[bot]', type: 'Bot' },
        }),
      ],
    });
    expect(result.reviews).toEqual([]);
    expect(result.rejected[0].reason).toBe('reviewer-account-id-not-capy');
  });

  it('records unrecognised wording as unknown, never no-issues', () => {
    expect(parseCapyReviewWording('Looks good to me.').verdict).toBe('unknown');
    expect(parseCapyReviewWording('').verdict).toBe('unknown');
    const result = readGithubCapyReviewEvidence({
      headSha: HEAD,
      reviews: [capyReview({ body: 'Ship it.' })],
    });
    expect(result.latestExactHead?.verdict).toBe('unknown');
  });

  it('keeps the API reader behind the same interface', () => {
    const github = readCapyReviewEvidence({
      reader: 'github-review',
      headSha: HEAD,
      reviews: [capyReview()],
    });
    const api = readCapyReviewEvidence({
      reader: 'capy-api',
      headSha: HEAD,
    });
    expect(github.approval).toBe(false);
    expect(api.approval).toBe(false);
    expect(api.reason).toBe('api-reader-not-configured');
    expect(api.reader).toBe('capy-api');
  });
});

describe('shadow workflow contract', () => {
  const workflow = readFileSync(
    resolve(
      import.meta.dirname,
      '../../../.github/workflows/approval-evidence-shadow.yml'
    ),
    'utf8'
  );

  it('is report-only with read permissions', () => {
    expect(workflow).toContain('contents: read');
    expect(workflow).toContain('pull-requests: read');
    expect(workflow).not.toMatch(/contents:\s*write/);
    expect(workflow).not.toMatch(/pull-requests:\s*write/);
    expect(workflow).not.toContain('continue-on-error: true');
    expect(workflow).toContain('persist-credentials: false');
    expect(workflow).not.toContain('pull_request_target');
  });
});
