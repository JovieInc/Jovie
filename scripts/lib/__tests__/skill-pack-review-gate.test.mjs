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
