import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseNumstatZ } from '../merge-group-local-evidence.mjs';
import { runPolicy } from '../merge-group-member-policy.mjs';
import {
  changedSkillPacks,
  enforceSkillPackReview,
} from '../skill-pack-review-gate.mjs';

const BASE = '1'.repeat(40);
const HEAD = '3'.repeat(40);
const SOURCE_101 = 'a'.repeat(40);
const TREE = '4'.repeat(40);

function event(overrides = {}) {
  return {
    action: 'checks_requested',
    repository: { full_name: 'JovieInc/Jovie' },
    merge_group: {
      base_ref: 'refs/heads/main',
      base_sha: BASE,
      head_ref: 'refs/heads/gh-readonly-queue/main/pr-102-base',
      head_sha: HEAD,
      head_commit: { id: HEAD },
      ...overrides,
    },
  };
}

function commit(sha, parent, number) {
  return {
    sha,
    parents: [{ sha: parent }],
    commit: {
      message: `fix(ci): queue member ${number} (#${number})`,
      committer: {
        name: 'GitHub',
        email: 'noreply@github.com',
      },
      verification: {
        verified: true,
        reason: 'valid',
      },
    },
  };
}

function comparison(commits) {
  return {
    status: 'ahead',
    ahead_by: commits.length,
    behind_by: 0,
    total_commits: commits.length,
    base_commit: { sha: BASE },
    merge_base_commit: { sha: BASE },
    commits,
  };
}

function review(id, state, overrides = {}) {
  return {
    id,
    state,
    submitted_at: `2026-07-18T00:00:0${id}Z`,
    commit_id: SOURCE_101,
    author_association: 'MEMBER',
    user: { login: 'reviewer', type: 'User' },
    ...overrides,
  };
}

describe('skill-pack-review-gate on source and queue', () => {
  const files = [
    {
      filename: '.claude/skills/eve/SKILL.md',
      status: 'modified',
      additions: 1,
      deletions: 0,
      sha: TREE,
    },
  ];
  const source = {
    number: 101,
    state: 'open',
    base: { ref: 'main' },
    head: { sha: SOURCE_101, repo: { fork: false } },
    labels: [],
    user: { login: 'pack-author' },
    changed_files: 1,
  };
  const manifest = {
    packs: [{ name: 'eve', localPaths: ['.claude/skills/eve'] }],
  };
  const marker = (kind, value) => `<!-- ${kind} ${JSON.stringify(value)} -->`;
  const receipt = marker('skill-pack-review/v1', {
    head: SOURCE_101,
    verdict: 'approve',
    reviewer: 'independent-model',
  });
  const evalReceipt = marker('jovie-skill-eval-receipt/v1', {
    head: SOURCE_101,
    verdict: 'earns-its-place',
    skill: 'eve',
  });

  it.each([
    { name: 'absent', body: '', reviews: [], pass: false },
    { name: 'self-asserted', body: receipt, reviews: [], pass: false },
    {
      name: 'attested',
      body: receipt,
      reviews: [review(1, 'COMMENTED', { body: receipt })],
      pass: true,
    },
    {
      name: 'passing eval',
      body: evalReceipt,
      reviews: [review(1, 'COMMENTED', { body: evalReceipt })],
      pass: true,
    },
    {
      name: 'stale',
      body: receipt,
      reviews: [review(1, 'COMMENTED', { body: receipt, commit_id: HEAD })],
      pass: false,
    },
    {
      name: 'human approval',
      body: '',
      reviews: [review(1, 'APPROVED')],
      pass: true,
    },
    {
      name: 'dismissed approval',
      body: '',
      reviews: [review(1, 'APPROVED'), review(2, 'DISMISSED')],
      pass: false,
    },
    {
      name: 'bot approval',
      body: '',
      reviews: [review(1, 'APPROVED', { user: { login: 'bot', type: 'Bot' } })],
      pass: false,
    },
  ])(
    'uses the same $name evidence decision on source and merge_group',
    async ({ body, reviews, pass }) => {
      const pr = { ...source, body };
      const request = async path => {
        if (path.includes('/compare/')) {
          return { data: { ...comparison([commit(HEAD, BASE, 101)]), files } };
        }
        if (path.includes('/files?')) return { data: files };
        if (path.includes('/reviews?')) return { data: reviews };
        if (path.endsWith('/pulls/101')) return { data: pr };
        throw new Error(`unexpected request: ${path}`);
      };
      const log = () => {};
      const sourceResult = enforceSkillPackReview({
        pr,
        files,
        manifest,
        manifestChange: undefined,
        repository: 'JovieInc/Jovie',
        token: 'fixture-token',
        deadlineMs: 1000,
        request,
        log,
      });
      const queueResult = runPolicy({
        argv: ['--policy=size'],
        event: event(),
        env: {
          GH_TOKEN: 'fixture-token',
          SKILL_PACK_MANIFEST: fileURLToPath(
            new URL('../../skill-packs/packs.json', import.meta.url)
          ),
        },
        request,
        log,
        readLocal: async () => ({
          comparison: comparison([commit(HEAD, BASE, 101)]),
          files,
          tracked: { files: 1, bytes: 200 },
          treeSha: TREE,
        }),
      });
      if (pass) {
        await Promise.all([sourceResult, queueResult]);
      } else {
        await Promise.all(
          [sourceResult, queueResult].map(result =>
            expect(result).rejects.toThrow(
              'skill-pack-review-gate: PR #101 needs'
            )
          )
        );
      }
    }
  );
});

it('requires evidence when a vendored file is renamed outside the pack', () => {
  const files = parseNumstatZ(
    ['0\t0\t', '.claude/skills/eve/SKILL.md', 'docs/eve.md', ''].join('\0')
  );
  const eve = { name: 'eve', localPaths: ['.claude/skills/eve'] };
  expect(changedSkillPacks(files, { packs: [eve] }).packs).toEqual([eve]);
});

describe('a second agent reviewing a version update', () => {
  const OLD = 'b'.repeat(40);
  const NEW = 'c'.repeat(40);
  const eve = {
    name: 'eve',
    source: 'vercel/eve',
    localPaths: ['.claude/skills/eve'],
    ref: OLD,
  };
  const other = {
    name: 'ai-sdk',
    source: 'vercel-labs/ai',
    localPaths: ['.claude/skills/ai-sdk'],
    ref: OLD,
  };
  const moved = { ...eve, ref: NEW, previousRef: OLD };
  const files = [
    { filename: '.claude/skills/eve/SKILL.md' },
    { filename: 'scripts/skill-packs/packs.json' },
  ];
  const receipt = {
    head: SOURCE_101,
    verdict: 'approve',
    reviewer: 'model-b',
    author: 'model-a',
    packs: ['eve'],
  };
  const agentBody = value =>
    `<!-- skill-pack-agent-review/v1 ${JSON.stringify(value)} -->`;
  const agentReview = (value = receipt, overrides = {}) =>
    review(1, 'COMMENTED', {
      user: { login: 'capy-ai[bot]', type: 'Bot' },
      author_association: 'CONTRIBUTOR',
      body: agentBody(value),
      ...overrides,
    });
  const passes = async ({
    after = [moved, other],
    reviews = [agentReview()],
    author = 'jovie-bot[bot]',
    body = '',
    changedFiles = files,
    manifestChange = {
      before: { version: 1, packs: [eve, other] },
      after: { version: 1, packs: after },
    },
  } = {}) =>
    enforceSkillPackReview({
      pr: {
        number: 101,
        head: { sha: SOURCE_101 },
        user: { login: author },
        body,
      },
      files: changedFiles,
      manifest: { version: 1, packs: [eve, other] },
      manifestChange,
      repository: 'JovieInc/Jovie',
      token: 'fixture-token',
      deadlineMs: 1000,
      request: async () => ({ data: reviews }),
      log: () => {},
    }).then(
      () => true,
      error => {
        expect(error.message).toContain('PR #101 needs');
        return false;
      }
    );

  it('passes the updater moving a pack we already have', async () => {
    expect(await passes()).toBe(true);
  });

  it('passes when the update leaves out more of upstream', async () => {
    const after = [
      {
        ...moved,
        note: 'Drops the section our version lacks.',
        scope: { excludeSections: { 'SKILL.md': ['## Not ours'] } },
      },
      other,
    ];
    expect(await passes({ after })).toBe(true);
  });

  it.each([
    ['a new source', [{ ...moved, source: 'someone/else' }, other]],
    ['a new path', [{ ...moved, localPaths: ['.claude'] }, other]],
    ['a wider scope', [{ ...moved, scope: { include: ['**'] } }, other]],
    ['a new pack', [moved, other, { ...moved, name: 'new' }]],
    ['a pin with no history', [{ ...eve, ref: NEW }, other]],
    ['a pack changed without content', [moved, { ...other, ref: NEW }]],
    ['no version move', [{ ...eve, note: 'reworded' }, other]],
  ])('still needs a person for %s', async (_name, after) => {
    expect(await passes({ after })).toBe(false);
  });

  it('still needs a person for our own edit to a pack', async () => {
    expect(
      await passes({ changedFiles: [files[0]], manifestChange: undefined })
    ).toBe(false);
  });

  it('still needs a person for a file outside every pack', async () => {
    const changedFiles = [...files, { filename: 'docs/vendor/new/README.md' }];
    expect(await passes({ changedFiles })).toBe(false);
  });

  it.each([
    ['another author', { author: 'itstimwhite' }],
    ['no review', { reviews: [] }],
    [
      'a receipt only in the PR body',
      { reviews: [], body: agentBody(receipt) },
    ],
    [
      'another bot',
      {
        reviews: [
          agentReview(receipt, { user: { login: 'other[bot]', type: 'Bot' } }),
        ],
      },
    ],
    [
      'a person account named like the app',
      {
        reviews: [
          agentReview(receipt, { user: { login: 'capy-ai', type: 'User' } }),
        ],
      },
    ],
    ['an older head', { reviews: [agentReview(receipt, { commit_id: HEAD })] }],
    [
      'the same model',
      { reviews: [agentReview({ ...receipt, author: 'Model-B' })] },
    ],
    ['no model named', { reviews: [agentReview({ ...receipt, author: '' })] }],
    ['a pack left out', { reviews: [agentReview({ ...receipt, packs: [] })] }],
    [
      'a refusal',
      { reviews: [agentReview({ ...receipt, verdict: 'reject' })] },
    ],
    [
      'a newer review that takes it back',
      {
        reviews: [
          agentReview(),
          agentReview({ ...receipt, verdict: 'reject' }, { id: 2 }),
        ],
      },
    ],
    [
      'a person asking for changes',
      { reviews: [agentReview(), review(3, 'CHANGES_REQUESTED')] },
    ],
  ])('refuses %s', async (_name, options) => {
    expect(await passes(options)).toBe(false);
  });
});
