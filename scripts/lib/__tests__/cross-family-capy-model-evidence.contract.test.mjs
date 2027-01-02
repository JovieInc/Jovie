import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateCrossFamilyLaneAdmission,
  evaluateCrossFamilyLaneAdmissionWithEvidence,
} from '../cross-family-lane-admission.mjs';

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
    files: [{ filename: 'apps/web/styles/theme.css', status: 'modified' }],
  },
};
const openAiWriter = {
  ...agentPr,
  body: 'Builder-model: openai/gpt-6.3-astra\nBuilder-family: openai\nBuilder-session: JOVI-42',
};

for (const { provider, pr, allowed, reason } of [
  {
    provider: 'OpenAI',
    pr: everydayChange.pr,
    allowed: true,
    reason: 'cross-family-capy-native-review',
  },
  {
    provider: 'OpenAI',
    pr: openAiWriter,
    allowed: false,
    reason: 'same-family',
  },
  {
    provider: 'Grok',
    pr: everydayChange.pr,
    allowed: false,
    reason: 'capy-review-grok-model',
  },
  {
    provider: 'Future Labs',
    pr: everydayChange.pr,
    allowed: false,
    reason: 'capy-review-model-unverifiable',
  },
]) {
  test(`full unavailable-ID ${provider} footer for ${pr === openAiWriter ? 'OpenAI' : 'Cursor'} builder`, () => {
    const verdict = evaluateCrossFamilyLaneAdmission({
      ...everydayChange,
      pr,
      reviews: [
        {
          ...cleanReview,
          body: `${cleanReview.body}\nReviewer-model: ${provider} model, exact ID unavailable`,
        },
      ],
    });
    assert.equal(verdict.allowed, allowed, verdict.reason);
    assert.equal(verdict.reason, reason);
  });
}

test('older same-family evidence still holds an unnamed current review', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    pr: openAiWriter,
    reviews: [
      {
        ...cleanReview,
        commit_id: OLD_HEAD,
        submitted_at: '2026-12-30T20:34:33Z',
        body: 'Reviewer-model: openai/gpt-6.3-astra',
      },
      cleanReview,
    ],
  });
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'same-family');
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
    pr: openAiWriter,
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

test('a recognized Capy comment cannot mask an unknown declaration for an unnamed review', () => {
  const verdict = evaluateCrossFamilyLaneAdmission({
    ...everydayChange,
    comments: [
      {
        authorLogin: 'capy-ai[bot]',
        body: 'Reviewer-family: anthropic\nReviewer-provider: Future Labs',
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

test('unnamed evidence reads the full inline list, including older model statements', async () => {
  const pull = 'repos/jovieinc/jovie/pulls/42';
  const inlinePaths = [];
  const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
    { ...everydayChange, changedFiles: null, inlineComments: null },
    pull,
    path => {
      if (path === pull)
        return {
          head: { sha: HEAD },
          base: { sha: OLD_HEAD },
          changed_files: 1,
        };
      if (path === `${pull}/files?per_page=100&page=1`)
        return everydayChange.changedFiles.files;
      inlinePaths.push(path);
      if (path === `${pull}/comments?per_page=100&page=1`)
        return Array.from({ length: 100 }, () => ({
          user: { login: 'human' },
          body: 'A note.',
        }));
      assert.equal(path, `${pull}/comments?per_page=100&page=2`);
      return [
        {
          user: cleanReview.user,
          body: 'Reviewer-model: anthropic/claude-opus-5-5',
          original_commit_id: OLD_HEAD,
        },
      ];
    }
  );
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'capy-review-model-missing');
  assert.equal(inlinePaths.length, 2);
});

test('non-conflicting named exact-head reviews otherwise match recorded main results', async () => {
  const sameFamilyBody = 'Reviewer-model: openai/gpt-6.3-astra';
  const named = {
    ...cleanReview,
    body: `${cleanReview.body}\nReviewer-model: anthropic/claude-opus-5-5`,
  };
  const older = {
    ...cleanReview,
    commit_id: OLD_HEAD,
    submitted_at: '2026-12-30T20:34:33Z',
    body: sameFamilyBody,
  };
  const namedChange = { ...everydayChange, pr: openAiWriter, reviews: [named] };
  const ok = (family, model, writerFamily, writerModel) => ({
    allowed: true,
    reason: 'cross-family-capy-native-review',
    reviewerModel: model,
    reviewerFamily: family,
    gate: {
      ok: false,
      mode: 'missing-attestation',
      reason: 'no-valid-cross-family-review',
      writer: {
        family: writerFamily,
        model: writerModel,
        source: 'pr-metadata',
      },
    },
  });
  const anthropic = ok(
    'anthropic',
    'anthropic/claude-opus-5-5',
    'openai',
    'openai/gpt-6.3-astra'
  );
  /** @type {Array<[string, Parameters<typeof evaluateCrossFamilyLaneAdmission>[0], object]>} */
  const cases = [
    [
      'unavailable-ID footer',
      {
        ...everydayChange,
        reviews: [
          {
            ...cleanReview,
            body: `${cleanReview.body}\nReviewer-model: OpenAI model, exact ID unavailable`,
          },
        ],
      },
      ok(
        'openai',
        'OpenAI model, exact ID unavailable',
        'cursor',
        'cursor/composer'
      ),
    ],
    [
      'superseded older same-family review',
      { ...namedChange, reviews: [older, named] },
      anthropic,
    ],
    [
      'earlier same-head same-family review',
      { ...namedChange, reviews: [{ ...older, commit_id: HEAD }, named] },
      anthropic,
    ],
    [
      'older Capy issue comment',
      {
        ...namedChange,
        comments: [
          {
            authorLogin: 'capy-ai[bot]',
            body: sameFamilyBody,
            createdAt: older.submitted_at,
          },
        ],
      },
      anthropic,
    ],
    [
      'old-head inline statement',
      {
        ...namedChange,
        inlineComments: [
          {
            user: named.user,
            body: sameFamilyBody,
            original_commit_id: OLD_HEAD,
          },
        ],
      },
      anthropic,
    ],
    [
      'same-family named review',
      {
        ...namedChange,
        reviews: [{ ...named, body: `${cleanReview.body}\n${sameFamilyBody}` }],
      },
      { allowed: false, reason: 'same-family', gate: undefined },
    ],
  ];
  for (const [label, input, expected] of cases) {
    assert.deepEqual(evaluateCrossFamilyLaneAdmission(input), expected, label);
    const reads = [];
    const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
      input,
      'repos/jovieinc/jovie/pulls/42',
      path => {
        reads.push(path);
        return input.inlineComments ?? [];
      }
    );
    assert.deepEqual(verdict, expected, label);
    assert.deepEqual(
      reads,
      'allowed' in expected && expected.allowed
        ? ['repos/jovieinc/jovie/pulls/42/comments?per_page=100&page=1']
        : [],
      label
    );
  }
});

const namedReview = {
  ...cleanReview,
  body: `${cleanReview.body}\nReviewer-model: anthropic/claude-opus-5-6`,
};
const namedInput = {
  ...everydayChange,
  pr: openAiWriter,
  reviews: [namedReview],
};
const pull = 'repos/jovieinc/jovie/pulls/42';
const inlineStatement = (body, original_commit_id = HEAD) => ({
  user: namedReview.user,
  body,
  commit_id: HEAD,
  original_commit_id,
});
const sameFamily = 'Reviewer-model: openai/gpt-6.3-astra';

test('two conflicting Reviewer-model lines in a named review hold', async () => {
  const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
    {
      ...namedInput,
      reviews: [{ ...namedReview, body: `${namedReview.body}\n${sameFamily}` }],
    },
    pull,
    () => []
  );
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'same-family');
});

for (const [label, statement, reason] of [
  ['a same-family inline statement', sameFamily, 'same-family'],
  [
    'an unverifiable inline statement',
    'Reviewer-provider: Future Labs',
    'capy-review-model-unverifiable',
  ],
]) {
  test(`a named review holds on ${label} on the current original head`, async () => {
    const pages = [];
    const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
      namedInput,
      pull,
      path => {
        pages.push(path);
        return pages.length === 1
          ? Array.from({ length: 100 }, () => ({
              user: { login: 'human' },
              body: 'Note',
            }))
          : [inlineStatement(statement)];
      }
    );
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.reason, reason);
    assert.deepEqual(
      pages,
      [1, 2].map(page => `${pull}/comments?per_page=100&page=${page}`)
    );
  });
}

for (const [label, read] of [
  [
    'unreadable',
    () => {
      throw new Error('unavailable');
    },
  ],
  ['malformed', () => [{ user: cleanReview.user, body: sameFamily }]],
  [
    'cut-off',
    () => Array.from({ length: 100 }, () => inlineStatement('A note.')),
  ],
]) {
  test(`a named review holds when its inline list is ${label}`, async () => {
    const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
      namedInput,
      pull,
      read
    );
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.reason, 'capy-inline-evidence-unreadable');
  });
}

test('only the original commit scopes inline models; an older one neither blocks nor admits', async () => {
  const oldStatement = inlineStatement(sameFamily, OLD_HEAD);
  const ok = await evaluateCrossFamilyLaneAdmissionWithEvidence(
    namedInput,
    pull,
    () => [oldStatement]
  );
  assert.equal(ok.allowed, true);
  assert.equal(ok.reason, 'cross-family-capy-native-review');
  const hold = await evaluateCrossFamilyLaneAdmissionWithEvidence(
    {
      ...namedInput,
      reviews: [{ ...namedReview, body: `${cleanReview.body}\n${sameFamily}` }],
    },
    pull,
    () => [inlineStatement(namedReview.body, OLD_HEAD)]
  );
  assert.equal(hold.allowed, false);
  assert.equal(hold.reason, 'same-family');
});

for (const [
  number,
  headSha,
  headRefName,
  session,
  submitted_at,
  advisoryAt,
  body,
] of [
  [
    '30384',
    '63c00ad959efc4ca765b9d53ae8ad4cd067d9ecf',
    'fix/jov-18116-standalone-music-dock',
    'JOVI-1093',
    '2027-01-02T11:13:30Z',
    '2027-01-02T09:51:37Z',
    'Capy found no issues.',
  ],
  [
    '30212',
    '1758fd06cc61a868ff4306bf5f996d2a9a94c2ae',
    'capy/jovi-851-jov-17957-flicker-replay',
    'JOVI-851',
    '2027-01-02T06:03:10Z',
    '2027-01-02T11:26:00Z',
    'Capy found no issues. It also left 1 note, which you can read in Capy.',
  ],
]) {
  test(`head of #${number} admits with an unnamed review and Capy advisory`, async () => {
    const reads = [];
    const verdict = await evaluateCrossFamilyLaneAdmissionWithEvidence(
      {
        ...everydayChange,
        headSha,
        pr: {
          authorLogin: 'itstimwhite',
          headRefName,
          body: openAiWriter.body.replace('JOVI-42', session),
        },
        reviews: [{ ...cleanReview, commit_id: headSha, submitted_at, body }],
        comments: [
          {
            authorLogin: 'capy-ai[bot]',
            createdAt: advisoryAt,
            body: 'Advisory review by anthropic/claude-opus-5-6, a Capy agent',
          },
        ],
      },
      `repos/jovieinc/jovie/pulls/${number}`,
      path => {
        reads.push(path);
        return [];
      }
    );
    assert.equal(verdict.allowed, true);
    assert.equal(verdict.reason, 'cross-family-capy-native-review');
    assert.deepEqual(reads, []);
  });
}
