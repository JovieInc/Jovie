import assert from 'node:assert/strict';
import test from 'node:test';
import { CAPY_REVIEW_SKIP_NOTE } from '../capy-review-gate.mjs';
import { classifyCrossFamilyChanges } from '../cross-family-change-risk.mjs';
import {
  capyReviewHasFindings,
  capyReviewHasNoFindings,
  crossFamilyReviewInFlight,
  evaluateCrossFamilyLaneAdmission,
  evaluateCrossFamilyLaneAdmissionWithEvidence,
  parseCapyReviewModel,
} from '../cross-family-lane-admission.mjs';
import {
  formatCrossFamilyAttestation,
  isValidBuilderSessionId,
  resolveWriterAgentId,
} from '../cross-family-review.mjs';

const HEAD = 'ac15d1860d52c019c9452fe38bc8e09eb4f5f5b9';
const OLD_HEAD = 'b'.repeat(40);
const agentPr = {
  headRefName: 'cursor/test-fc74',
  body: 'Builder-family: cursor\nBuilder-session: JOVI-42\n',
  authorLogin: 'cursor[bot]',
};

const cleanReview = {
  state: 'COMMENTED',
  commit_id: HEAD,
  submitted_at: '2026-12-31T20:34:33Z',
  user: { login: 'capy-ai[bot]' },
  body: 'Capy found no issues.',
};
const everydayPath = 'apps/web/styles/theme.css';
const file = (filename, status = 'modified') => ({ filename, status });
const everydayChange = {
  pr: { ...agentPr, body: `Builder-model: cursor/composer\n${agentPr.body}` },
  headSha: HEAD,
  comments: [],
  reviews: [cleanReview],
  reviewThreads: [],
  inlineComments: [],
  changedFiles: {
    baseSha: OLD_HEAD,
    headSha: HEAD,
    count: 1,
    files: [file(everydayPath)],
  },
};

test('exact-head unnamed clean Capy review admits a known everyday change', () => {
  const result = evaluateCrossFamilyLaneAdmission(everydayChange);
  assert.equal(result.allowed, true, result.reason);
  assert.equal(result.reason, 'capy-clean-review-everyday');
  assert.equal('reviewerModel' in result, false);
  assert.equal('reviewerFamily' in result, false);
});

for (const [provider, reason] of [
  ['Grok', 'capy-review-grok-model'],
  ['xAI', 'capy-review-grok-model'],
  ['Future Labs', 'capy-review-model-unverifiable'],
]) {
  test(`explicit unavailable ${provider} model is not unnamed`, () => {
    const body = `Capy found no issues\n\nReviewed by a ${provider} model, exact ID unavailable`;
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      reviews: [{ ...cleanReview, body }],
    });
    assert.equal(verdict.allowed, false, verdict.reason);
    assert.equal(verdict.reason, reason);
  });
}

test('separate OpenAI provider comment holds the same-family builder on an everyday file', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    pr: {
      ...agentPr,
      body: 'Builder-model: openai/gpt-6.3-astra\nBuilder-family: openai\nBuilder-session: JOVI-42',
    },
    comments: [
      {
        authorLogin: 'capy-ai[bot]',
        body: 'OpenAI model, exact ID unavailable',
      },
    ],
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'same-family');
});

test('unknown model statement in a Capy issue or inline comment is not unnamed', () => {
  const body = 'Future Labs model, exact ID unavailable';
  for (const evidence of [
    { comments: [{ authorLogin: 'capy-ai', body }] },
    { inlineComments: [{ user: cleanReview.user, body }] },
  ]) {
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      ...evidence,
    });
    assert.equal(verdict.allowed, false, verdict.reason);
    assert.equal(verdict.reason, 'capy-review-model-unverifiable');
  }
});

test('recognized provenance cannot mask a second explicit unknown declaration', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    reviews: [
      {
        ...cleanReview,
        body: `${cleanReview.body}\nReviewer-family: anthropic\nReviewer-provider: Future Labs`,
      },
    ],
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'capy-review-model-unverifiable');
});

test('ordinary Capy badge and note prose are not model declarations', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    reviews: [
      {
        ...cleanReview,
        body: `${cleanReview.body}\n\nLeft 1 note about the data model.\n<!-- capy-badge:start -->\nCapy review badge\n<!-- capy-badge:end -->`,
      },
    ],
  });
  assert.equal(verdict.allowed, true, verdict.reason);
  assert.equal(verdict.reason, 'capy-clean-review-everyday');
});

const sensitivePaths = [
  ['pricing', 'apps/web/data/marketingPricingPlans.ts'],
  ['planted sign-in change', 'apps/web/app/(auth)/signin/page.tsx'],
  ['auth package', 'packages/auth-routing/index.ts'],
  ['native session', 'apps/ios/Jovie/Core/NativeSessionTokenStore.swift'],
  ['audience data', 'apps/web/app/app/(shell)/audience/page.tsx'],
  ['notification handling', 'apps/desktop/src/desktop-notifications.ts'],
  ['database SQL', 'apps/web/drizzle/migrations/0211_playlist_drafts.sql'],
  ['middleware', 'apps/console/middleware.ts'],
  ['environment', 'apps/desktop/src/env.ts'],
  ['security headers', 'packages/ui/security-headers.ts'],
  ['workflow rules', '.github/workflows/merge-queue-green-enroll.yml'],
  ['factory lane scripts', 'scripts/lib/cross-family-lane-admission.mjs'],
  ['code ownership', '.github/CODEOWNERS'],
  ['unclassified path', 'unclassified/adapter.ts'],
];

for (const [group, path] of sensitivePaths) {
  test(`unnamed exact-head Capy review holds ${group}`, () => {
    const changedFiles = {
      ...everydayChange.changedFiles,
      files: [file(path)],
    };
    assert.equal(classifyCrossFamilyChanges(changedFiles, HEAD).path, path);
    assert.equal(
      evaluateCrossFamilyLaneAdmission({ ...everydayChange, changedFiles })
        .allowed,
      false
    );
  });
}

test('rename out of a sensitive path is held', () => {
  const original = 'apps/web/components/features/auth/EmailCodeAuthForm.tsx';
  const changedFiles = {
    ...everydayChange.changedFiles,
    files: [{ ...file(everydayPath, 'renamed'), previous_filename: original }],
  };
  assert.equal(classifyCrossFamilyChanges(changedFiles, HEAD).path, original);
  assert.equal(
    evaluateCrossFamilyLaneAdmission({ ...everydayChange, changedFiles })
      .allowed,
    false
  );
});

/** @type {Array<[string, Partial<typeof everydayChange.changedFiles> | undefined]>} */
const incompleteFileCases = [
  ['missing', undefined],
  ['cut off', { count: 2 }],
  ['at the GitHub ceiling', { count: 3000 }],
  [
    'with duplicate entries',
    { count: 2, files: [file(everydayPath), file(everydayPath)] },
  ],
  ['with unreadable entries', { files: [null] }],
  [
    'with a rename missing its previous name',
    { files: [file(everydayPath, 'renamed')] },
  ],
  ['for an older head', { headSha: OLD_HEAD }],
];
for (const [label, changes] of incompleteFileCases) {
  test(`unnamed clean review holds a file list ${label}`, () => {
    const changedFiles = changes
      ? { ...everydayChange.changedFiles, ...changes }
      : undefined;
    assert.equal(
      evaluateCrossFamilyLaneAdmission({ ...everydayChange, changedFiles })
        .allowed,
      false
    );
  });
}

/** @type {Array<[string, Partial<Parameters<typeof evaluateCrossFamilyLaneAdmission>[0]>, string]>} */
const reviewHoldCases = [
  [
    'latest findings',
    { reviews: [{ ...cleanReview, body: 'Capy found 1 potential issue.' }] },
    'capy-review-has-findings',
  ],
  [
    'old review',
    { reviews: [{ ...cleanReview, commit_id: OLD_HEAD }] },
    'no-valid-cross-family-review',
  ],
  [
    'approve without clean text',
    { reviews: [{ ...cleanReview, state: 'APPROVED', body: '' }] },
    'capy-review-model-missing',
  ],
  [
    'Grok named by Capy',
    {
      comments: [
        { authorLogin: 'capy-ai[bot]', body: 'Reviewer-model: xai/grok-4.7' },
      ],
    },
    'capy-review-grok-model',
  ],
  [
    'same-family model named by Capy',
    {
      comments: [
        {
          authorLogin: 'capy-ai[bot]',
          body: 'Reviewer-model: cursor/composer',
        },
      ],
    },
    'same-family',
  ],
  [
    'model named by Capy inline',
    {
      inlineComments: [
        { user: cleanReview.user, body: 'Reviewer-model: xai/grok-4.7' },
      ],
    },
    'capy-review-grok-model',
  ],
  [
    'missing builder family',
    { pr: { ...agentPr, body: 'Builder-session: JOVI-42' } },
    'agent-pr-missing-builder-family',
  ],
  [
    'missing builder session',
    { pr: { ...agentPr, body: 'Builder-family: cursor' } },
    'agent-pr-missing-builder-session-id',
  ],
  [
    'unresolved finding',
    {
      reviewThreads: [
        {
          authorLogin: 'capy-ai',
          body: '<!-- capy:finding:patch-regression -->',
        },
      ],
    },
    'capy-unresolved-review-thread',
  ],
  [
    'newer change request',
    {
      reviews: [
        cleanReview,
        {
          state: 'CHANGES_REQUESTED',
          commit_id: HEAD,
          submitted_at: '2026-12-31T20:35:00Z',
          user: { login: 'maintainer' },
        },
      ],
    },
    'request-changes-newer-than-approval',
  ],
];
for (const [label, overrides, reason] of reviewHoldCases) {
  test(`everyday diff does not waive ${label}`, () => {
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      ...overrides,
    });
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.reason, reason);
  });
}

test('reads every file page and refuses if the exact diff moves', async () => {
  const pull = 'repos/jovieinc/jovie/pulls/42';
  const snapshot = {
    changed_files: 101,
    base: { sha: OLD_HEAD, ref: 'main' },
    head: { sha: HEAD },
  };
  const input = {
    ...everydayChange,
    changedFiles: undefined,
    inlineComments: undefined,
  };
  for (const scenario of ['complete', 'cut off', 'moved']) {
    const pages = [];
    const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
      input,
      pull,
      async path => {
        const confirm = pages.includes(pull);
        pages.push(path);
        if (path === pull) {
          return confirm && scenario === 'moved'
            ? { ...snapshot, head: { sha: OLD_HEAD } }
            : snapshot;
        }
        if (path.endsWith('/files?per_page=100&page=1')) {
          return Array.from({ length: 100 }, (_, i) => file(`docs/a-${i}.md`));
        }
        if (path.endsWith('/files?per_page=100&page=2')) {
          return scenario === 'cut off' ? [] : [file('docs/b.md')];
        }
        assert.equal(path, `${pull}/comments?per_page=100&page=1`);
        return [];
      }
    );
    assert.ok(pages.includes(`${pull}/files?per_page=100&page=2`));
    assert.equal(verdict.allowed, scenario === 'complete', scenario);
  }
});

test('resolveWriterAgentId accepts Capy thread codes and bc ids', () => {
  assert.equal(
    resolveWriterAgentId({
      body: 'Builder-family: cursor\nBuilder-session: JOVI-123\n',
    }),
    'JOVI-123'
  );
  assert.ok(isValidBuilderSessionId('bc-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'));
  assert.equal(
    resolveWriterAgentId({
      body: '<!-- agent-session: JOVI-9 -->\nBuilder-family: cursor\n',
    }),
    'JOVI-9'
  );
});

test('Review-pending in PR body does not waive cross-family admission', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: {
      ...agentPr,
      body: `${agentPr.body}\nReview-pending: review pending: no other family\n`,
    },
    headSha: HEAD,
    comments: [],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('non-Capy comment with skip note does not waive admission', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: CAPY_REVIEW_SKIP_NOTE, authorLogin: 'itstimwhite' }],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('machine-identity skip note does not waive cross-family admission', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: CAPY_REVIEW_SKIP_NOTE, authorLogin: 'cursor[bot]' }],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('capy skip-note comment does not waive gate (credits hold until review)', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: CAPY_REVIEW_SKIP_NOTE, authorLogin: 'capy-ai[bot]' }],
    reviews: [],
  });
  assert.equal(result.allowed, false);
});

test('latest exact-head Capy findings beat an earlier clean review', () => {
  const attestation = formatCrossFamilyAttestation({
    headSha: HEAD,
    writerFamily: 'cursor',
    reviewerFamily: 'anthropic',
    writerAgentId: 'bc-11111111-2222-3333-4444-555555555555',
    reviewerAgentId: 'bc-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    reviewerModel: 'claude-sonnet',
    reviewedAt: '2026-12-31T10:00:00.000Z',
  });
  const deny = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [{ body: attestation, authorLogin: 'gemini-code-assist[bot]' }],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T10:00:00Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Advisory review by claude-sonnet, a Capy agent\n\nCapy found no issues.',
      },
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T19:00:00Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found 2 potential issues (2 medium).',
      },
    ],
  });
  assert.equal(deny.allowed, false);
  assert.equal(deny.reason, 'capy-review-has-findings');
});

test('stale @codex trigger on an old head does not hold a new head', () => {
  const inFlight = crossFamilyReviewInFlight({
    headSha: HEAD,
    comments: [
      {
        body: '@codex review',
        authorLogin: 'itstimwhite',
        createdAt: '2026-12-31T10:00:00Z',
      },
    ],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: OLD_HEAD,
        submitted_at: '2026-12-31T10:05:00Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.',
      },
    ],
    prBody: agentPr.body,
  });
  assert.equal(inFlight, false);
});

test('Capy found no issues with an informational note is not a summary finding', () => {
  const body =
    'Capy found no issues. It also left 1 note, which you can read in Capy.';
  assert.equal(capyReviewHasFindings(body), false);
  assert.equal(capyReviewHasNoFindings(body), true);
});

test('parseCapyReviewModel accepts Capy unavailable-model prose', () => {
  assert.equal(
    parseCapyReviewModel('records "OpenAI model, exact ID unavailable."'),
    'vercel-ai-gateway/openai'
  );
  assert.equal(
    parseCapyReviewModel('Reviewer-family: anthropic'),
    'vercel-ai-gateway/anthropic'
  );
});

test('exact-head Capy no issues without model holds until family is known', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T20:34:33Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues. It also left 1 note, which you can read in Capy.',
      },
    ],
    reviewThreads: [],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-review-model-missing');
});

test('exact-head Capy no issues plus note admits when capy-ai names provider', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [
      {
        body: 'The review for this head records OpenAI model, exact ID unavailable.',
        authorLogin: 'capy-ai[bot]',
        createdAt: '2026-12-31T20:35:00Z',
      },
    ],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T20:34:33Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues. It also left 1 note, which you can read in Capy.',
      },
    ],
    reviewThreads: [],
  });
  assert.equal(result.allowed, true);
  assert.equal(result.reason, 'cross-family-capy-native-review');
});

test('unresolved Capy finding on an older head still holds after GitHub re-pin', () => {
  const result = evaluateCrossFamilyLaneAdmission({
    pr: agentPr,
    headSha: HEAD,
    comments: [],
    reviews: [
      {
        state: 'COMMENTED',
        commit_id: HEAD,
        submitted_at: '2026-12-31T20:34:33Z',
        user: { login: 'capy-ai[bot]' },
        body: 'Capy found no issues.',
      },
    ],
    reviewThreads: [
      {
        isResolved: false,
        isOutdated: false,
        commitOid: OLD_HEAD,
        authorLogin: 'capy-ai',
        body: '### Stale finding\n\n<!-- capy:finding:01REPINHEADTEST -->',
      },
    ],
  });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'capy-unresolved-review-thread');
});

test('@capy trigger waits for an exact-head Capy review', () => {
  const inFlight = crossFamilyReviewInFlight({
    headSha: HEAD,
    comments: [
      {
        body: '@capy review',
        authorLogin: 'itstimwhite',
        createdAt: '2026-12-31T19:20:00Z',
      },
    ],
    reviews: [],
    prBody: agentPr.body,
  });
  assert.equal(inFlight, true);
});
